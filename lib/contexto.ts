import { isUuid, normalizarDescripcion } from "@/lib/facturas-shared";
import { fichaProveedorPublica, listarRelaciones, productosDeAlias, unidadesPresentacionCompra } from "@/lib/fichas";
import { esEsquemaPendiente, FichaError, sugerirCantidad, unidadesDePedido } from "@/lib/fichas-shared";
import { listarFotosInternas } from "@/lib/fotos-internas";
import {
  AmbiguoError,
  CONTEXTO_MOVIMIENTOS,
  coincideTextoLinea,
  numeroLineaDePregunta,
  type CandidatoContexto,
  type ConsultaContexto,
} from "@/lib/hechos-shared";
import { coincidenciasCatalogoExterno, contarCatalogoExterno, listarArchivosProveedor } from "@/lib/catalogo-externo";
import { listarHechos } from "@/lib/hechos";
import { listarHechosNegocio } from "@/lib/hechos-negocio";
import { todayDayKey } from "@/lib/local-day";
import { ventas28 } from "@/lib/pedidos-compra";
import { getSupabaseAdminClient } from "@/lib/supabase";

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function horasDesde(iso: string | null): number | null {
  if (!iso) {
    return null;
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) {
    return null;
  }
  return Math.max(0, Math.round((Date.now() - t) / 3_600_000));
}

type ProductoClave = CandidatoContexto & { fusionadoEn: string | null };

function mapProductoClave(row: Record<string, unknown>): ProductoClave {
  return {
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    codigoOdoo: text(row.codigo_odoo),
    fusionadoEn: text(row.fusionado_en),
  };
}

async function filaProducto(id: string): Promise<ProductoClave | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("products").select("id, nombre, codigo_odoo, fusionado_en").eq("id", id).maybeSingle();
  if (error) {
    if (esEsquemaPendiente(error) || /fusionado_en/i.test(error.message)) {
      const plano = await supabase.from("products").select("id, nombre, codigo_odoo").eq("id", id).maybeSingle();
      if (plano.error) {
        throw plano.error;
      }
      return plano.data ? mapProductoClave(plano.data as Record<string, unknown>) : null;
    }
    throw error;
  }
  return data ? mapProductoClave(data as Record<string, unknown>) : null;
}

async function seguirFusion(fila: ProductoClave): Promise<ProductoClave> {
  if (!fila.fusionadoEn) {
    return fila;
  }
  const destino = await filaProducto(fila.fusionadoEn);
  return destino ?? fila;
}

async function unicos(filas: ProductoClave[]): Promise<ProductoClave[]> {
  const vistos = new Set<string>();
  const resultado: ProductoClave[] = [];
  for (const fila of filas) {
    const destino = await seguirFusion(fila);
    if (!vistos.has(destino.id)) {
      vistos.add(destino.id);
      resultado.push(destino);
    }
  }
  return resultado;
}

function exigirUno(filas: ProductoClave[]): ProductoClave {
  if (!filas.length) {
    throw new FichaError("No encontramos ese producto", 404);
  }
  if (filas.length > 1) {
    throw new AmbiguoError(filas.map(({ id, nombre, codigoOdoo }) => ({ id, nombre, codigoOdoo })));
  }
  return filas[0];
}

async function buscarPorClave(clave: string): Promise<ProductoClave[]> {
  const supabase = getSupabaseAdminClient();
  if (isUuid(clave)) {
    const fila = await filaProducto(clave);
    return fila ? [fila] : [];
  }
  const [porOdoo, porBarras, extras, aliasOdoo] = await Promise.all([
    supabase.from("products").select("id, nombre, codigo_odoo, fusionado_en").eq("codigo_odoo", clave),
    supabase.from("products").select("id, nombre, codigo_odoo, fusionado_en").eq("codigo_barras", clave),
    supabase.from("producto_codigos_barras").select("producto_id").eq("codigo", clave),
    supabase.from("producto_codigos_odoo").select("producto_id").eq("codigo", clave),
  ]);
  if (porOdoo.error) {
    throw porOdoo.error;
  }
  if (porBarras.error) {
    throw porBarras.error;
  }
  const ids = new Set<string>();
  const filas = new Map<string, ProductoClave>();
  for (const row of [...(porOdoo.data ?? []), ...(porBarras.data ?? [])]) {
    const mapped = mapProductoClave(row as Record<string, unknown>);
    filas.set(mapped.id, mapped);
    ids.add(mapped.id);
  }
  if (extras.error && !esEsquemaPendiente(extras.error)) {
    throw extras.error;
  }
  if (aliasOdoo.error && !esEsquemaPendiente(aliasOdoo.error) && !/producto_codigos_odoo/i.test(aliasOdoo.error.message)) {
    throw aliasOdoo.error;
  }
  for (const row of extras.data ?? []) {
    ids.add(String(row.producto_id));
  }
  for (const row of aliasOdoo.data ?? []) {
    ids.add(String(row.producto_id));
  }
  for (const id of Array.from(ids)) {
    if (!filas.has(id)) {
      const fila = await filaProducto(id);
      if (fila) {
        filas.set(id, fila);
      }
    }
  }
  return Array.from(filas.values());
}

async function resolverProductoClave(clave: string): Promise<string> {
  const encontrados = await unicos(await buscarPorClave(clave));
  return exigirUno(encontrados).id;
}

async function resolverPorAlias(proveedorId: string, textoLinea: string): Promise<string | null> {
  const norm = normalizarDescripcion(textoLinea);
  if (!norm) {
    return null;
  }
  const ids = await productosDeAlias(proveedorId, norm);
  if (!ids.length) {
    return null;
  }
  const filas: ProductoClave[] = [];
  for (const id of ids) {
    const fila = await filaProducto(id);
    if (fila) {
      filas.push(fila);
    }
  }
  return exigirUno(await unicos(filas)).id;
}

async function movimientosDe(productoId: string) {
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("existencias_movimientos")
      .select("id, tipo, cantidad, existencia_despues, actor, notas, ocurrido_en, creado_en, ref_tipo, ref_id")
      .eq("producto_id", productoId)
      .order("ocurrido_en", { ascending: false })
      .limit(CONTEXTO_MOVIMIENTOS);
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => {
      const tipo = String(row.tipo);
      return {
        id: String(row.id),
        tipo: tipo === "consumo_interno" ? "consumoInterno" : tipo,
        cantidad: num(row.cantidad),
        existenciaDespues: num(row.existencia_despues),
        actor: text(row.actor),
        notas: text(row.notas),
        ocurridoEn: text(row.ocurrido_en) ?? text(row.creado_en),
        refTipo: text(row.ref_tipo),
        refId: text(row.ref_id),
      };
    });
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

async function ultimoConteoDe(productoId: string, contadoEn: string | null) {
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("existencias_movimientos")
      .select("ocurrido_en, creado_en")
      .eq("producto_id", productoId)
      .eq("tipo", "conteo")
      .order("ocurrido_en", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (error) {
      throw error;
    }
    const ocurridoEn = text(data?.ocurrido_en) ?? text(data?.creado_en) ?? contadoEn;
    return {
      fuente: "existencias_movimientos" as const,
      ocurridoEn,
      horas: horasDesde(ocurridoEn),
    };
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return { fuente: "products" as const, ocurridoEn: contadoEn, horas: horasDesde(contadoEn) };
    }
    throw error;
  }
}

async function fotosDe(productoId: string) {
  try {
    const fotos = await listarFotosInternas(productoId);
    return fotos.map((foto) => ({
      id: foto.id,
      tipo: foto.tipo,
      fecha: foto.fecha,
      origen: foto.origen,
      nota: foto.nota,
      subidoPor: foto.subidoPor,
      conteoId: foto.conteoId,
      facturaId: foto.facturaId,
    }));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

type PreguntaAbierta = {
  id: string;
  facturaId: string;
  lineaNumero: number | null;
  campo: string | null;
  pregunta: string;
  creadoEn: string | null;
};

function mapPregunta(row: {
  id: unknown;
  factura_id: unknown;
  linea_numero: unknown;
  campo: unknown;
  pregunta: unknown;
  created_at: unknown;
}): PreguntaAbierta {
  const pregunta = String(row.pregunta ?? "");
  return {
    id: String(row.id),
    facturaId: String(row.factura_id),
    lineaNumero: numeroLineaDePregunta(num(row.linea_numero), pregunta),
    campo: text(row.campo),
    pregunta,
    creadoEn: text(row.created_at),
  };
}

function claveLinea(facturaId: unknown, numero: number | null): string | null {
  return numero == null ? null : `${facturaId}:${numero}`;
}

async function resolverProveedor(clave: string): Promise<string> {
  const supabase = getSupabaseAdminClient();
  if (isUuid(clave)) {
    const { data, error } = await supabase.from("proveedores").select("id").eq("id", clave).maybeSingle();
    if (error) {
      throw error;
    }
    if (!data) {
      throw new FichaError("No encontramos ese proveedor", 404);
    }
    return String(data.id);
  }
  const needle = clave.trim();
  const seguro = needle.replace(/[%_,()]/g, " ");
  const [exactasRes, incluyeRes] = await Promise.all([
    supabase.from("proveedores").select("id, nombre").ilike("nombre", seguro).limit(8),
    supabase.from("proveedores").select("id, nombre").ilike("nombre", `%${seguro}%`).limit(8),
  ]);
  if (exactasRes.error) {
    throw exactasRes.error;
  }
  if (incluyeRes.error) {
    throw incluyeRes.error;
  }
  const mapear = (rows: Array<{ id: unknown; nombre: unknown }> | null) =>
    (rows ?? [])
      .map((row) => ({ id: String(row.id), nombre: String(row.nombre ?? "").trim() }))
      .filter((row) => row.nombre);
  const exactas = mapear(exactasRes.data).filter((row) => row.nombre.toLowerCase() === needle.toLowerCase());
  const candidatas = exactas.length ? exactas : mapear(incluyeRes.data);
  if (!candidatas.length) {
    throw new FichaError("No encontramos ese proveedor", 404);
  }
  if (candidatas.length > 1) {
    throw new AmbiguoError(
      candidatas.slice(0, 8).map((row) => ({ id: row.id, nombre: row.nombre, codigoOdoo: null })),
      "proveedor"
    );
  }
  return candidatas[0].id;
}

async function preguntasDeProducto(productoId: string): Promise<PreguntaAbierta[]> {
  try {
    const supabase = getSupabaseAdminClient();
    const { data: lineas, error: lineasError } = await supabase
      .from("factura_lineas")
      .select("factura_id, numero_linea")
      .eq("producto_id", productoId)
      .limit(200);
    if (lineasError) {
      throw lineasError;
    }
    const filas = lineas ?? [];
    if (!filas.length) {
      return [];
    }
    const facturaIds = Array.from(new Set(filas.map((row) => String(row.factura_id))));
    const claves = new Set(filas.map((row) => `${row.factura_id}:${row.numero_linea}`));
    const { data, error } = await supabase
      .from("factura_preguntas")
      .select("id, factura_id, linea_numero, campo, pregunta, created_at")
      .eq("estado", "abierta")
      .in("factura_id", facturaIds)
      .limit(200);
    if (error) {
      throw error;
    }
    return (data ?? [])
      .filter((row) => {
        const linea = numeroLineaDePregunta(num(row.linea_numero), String(row.pregunta ?? ""));
        const clave = claveLinea(row.factura_id, linea);
        return clave != null && claves.has(clave);
      })
      .map(mapPregunta);
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

async function preguntasDeProveedor(proveedorId: string, textoLinea: string): Promise<PreguntaAbierta[]> {
  try {
    const supabase = getSupabaseAdminClient();
    const { data: preguntas, error: preguntasError } = await supabase
      .from("factura_preguntas")
      .select("id, factura_id, linea_numero, campo, pregunta, created_at, facturas!inner(proveedor_id)")
      .eq("estado", "abierta")
      .eq("facturas.proveedor_id", proveedorId)
      .limit(200);
    if (preguntasError) {
      throw preguntasError;
    }
    const filas = preguntas ?? [];
    if (!filas.length) {
      return [];
    }
    const facturaIds = Array.from(new Set(filas.map((row) => String(row.factura_id))));
    const { data: lineas, error: lineasError } = await supabase
      .from("factura_lineas")
      .select("factura_id, numero_linea, descripcion_original, producto_normalizado")
      .in("factura_id", facturaIds)
      .limit(800);
    if (lineasError) {
      throw lineasError;
    }
    const lineasCoinciden = new Set<string>();
    for (const row of lineas ?? []) {
      if (
        coincideTextoLinea(textoLinea, text(row.descripcion_original)) ||
        coincideTextoLinea(textoLinea, text(row.producto_normalizado))
      ) {
        lineasCoinciden.add(`${row.factura_id}:${row.numero_linea}`);
      }
    }
    return filas
      .filter((row) => {
        const pregunta = String(row.pregunta ?? "");
        const linea = numeroLineaDePregunta(num(row.linea_numero), pregunta);
        const deLinea = claveLinea(row.factura_id, linea) != null && lineasCoinciden.has(`${row.factura_id}:${linea}`);
        return deLinea || coincideTextoLinea(textoLinea, pregunta);
      })
      .map(mapPregunta);
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

async function unidadesVendidas28(productoId: string): Promise<number> {
  try {
    const totales = await ventas28([productoId], todayDayKey());
    return totales.get(productoId) ?? 0;
  } catch {
    return 0;
  }
}

async function sugeridoDe(
  productoId: string,
  proveedorId: string,
  ficha: { maximo: number | null; existencia: number | null; multiploPedido: number | null }
) {
  const [relacion, presentacion, vendidas] = await Promise.all([
    listarRelaciones({ productoId, proveedorId }),
    unidadesPresentacionCompra(productoId, proveedorId),
    unidadesVendidas28(productoId),
  ]);
  const vinculo = relacion[0];
  const sugerido = sugerirCantidad({
    maximo: ficha.maximo,
    existencia: ficha.existencia,
    unidadesPorCaja: unidadesDePedido(ficha.multiploPedido, presentacion?.unidades ?? null),
    ultimoCosto: vinculo?.ultimoCosto ?? null,
    unidadesVendidas28: vendidas,
  });
  return {
    fuente: "products" as const,
    cajas: sugerido.cajas,
    unidades: sugerido.unidades,
    velocidadDiaria: sugerido.velocidadDiaria,
    ultimoCosto: sugerido.ultimoCosto,
    motivo: sugerido.motivo,
    presentacion: presentacion?.presentacion ?? null,
    unidadesPorCaja: unidadesDePedido(ficha.multiploPedido, presentacion?.unidades ?? null),
  };
}

async function productoDeContexto(productoId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("products")
    .select("id, nombre, marca, categoria, codigo_odoo, codigo_barras, activo, minimo, maximo, multiplo_pedido, punto_reorden, notas, existencia, existencia_contada_en")
    .eq("id", productoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese producto", 404);
  }
  return {
    id: String(data.id),
    nombre: String(data.nombre ?? ""),
    marca: text(data.marca),
    categoria: text(data.categoria),
    codigoOdoo: text(data.codigo_odoo),
    codigoBarras: text(data.codigo_barras),
    activo: data.activo !== false,
    minimo: num(data.minimo),
    maximo: num(data.maximo),
    multiploPedido: num(data.multiplo_pedido),
    puntoReorden: num(data.punto_reorden),
    notas: text(data.notas),
    existencia: num(data.existencia),
    contadoEn: text(data.existencia_contada_en),
  };
}

async function contextoDeProducto(productoId: string, proveedorId: string | null) {
  const [ficha, movimientos, fotos, preguntas, hechos, hechosNegocio, conteo, relaciones] = await Promise.all([
    productoDeContexto(productoId),
    movimientosDe(productoId),
    fotosDe(productoId),
    preguntasDeProducto(productoId),
    listarHechos({ productoId }),
    listarHechosNegocio({ productoId }),
    ultimoConteoDe(productoId, null),
    listarRelaciones({ productoId }),
  ]);
  const ocurridoEn = conteo.ocurridoEn ?? ficha.contadoEn;
  const proveedores = relaciones.map((item) => ({
    proveedorId: item.proveedorId,
    proveedorNombre: item.proveedorNombre,
    principal: item.principal,
    codigoProveedor: item.codigoProveedor,
    descripcionesFactura: item.descripcionesFactura,
    presentacionCompraId: item.presentacionCompraId,
    ultimoCosto: item.ultimoCosto,
    ultimaCompraEn: item.ultimaCompraEn,
    activo: item.activo,
  }));
  const sugerido = proveedorId
    ? await sugeridoDe(productoId, proveedorId, {
        maximo: ficha.maximo,
        existencia: ficha.existencia,
        multiploPedido: ficha.multiploPedido,
      })
    : null;
  return {
    producto: {
      fuente: "products" as const,
      id: ficha.id,
      nombre: ficha.nombre,
      marca: ficha.marca,
      categoria: ficha.categoria,
      codigoOdoo: ficha.codigoOdoo,
      codigoBarras: ficha.codigoBarras,
      activo: ficha.activo,
      minimo: ficha.minimo,
      maximo: ficha.maximo,
      multiploPedido: ficha.multiploPedido,
      puntoReorden: ficha.puntoReorden,
      notas: ficha.notas,
    },
    existencia: {
      fuente: "products" as const,
      stock: ficha.existencia,
      contadoEn: ficha.contadoEn,
    },
    ultimoConteo: { ...conteo, ocurridoEn, horas: horasDesde(ocurridoEn) },
    movimientos: { fuente: "existencias_movimientos" as const, items: movimientos },
    proveedores: { fuente: "producto_proveedor" as const, items: proveedores },
    fotosInternas: { fuente: "producto_fotos_internas" as const, items: fotos },
    preguntasAbiertas: { fuente: "factura_preguntas" as const, items: preguntas },
    hechos: { fuente: "hechos" as const, items: hechos },
    hechosNegocio: { fuente: "hechos_negocio" as const, items: hechosNegocio },
    sugerido,
  };
}

async function idsLineasDeTexto(proveedorId: string, textoLinea: string): Promise<Set<string>> {
  const ids = new Set<string>();
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("factura_lineas")
      .select("id, descripcion_original, producto_normalizado, facturas!inner(proveedor_id)")
      .eq("facturas.proveedor_id", proveedorId)
      .limit(2000);
    if (error) {
      throw error;
    }
    for (const row of data ?? []) {
      if (
        coincideTextoLinea(textoLinea, text(row.descripcion_original)) ||
        coincideTextoLinea(textoLinea, text(row.producto_normalizado))
      ) {
        ids.add(String(row.id));
      }
    }
  } catch (error) {
    if (!esEsquemaPendiente(error)) {
      throw error;
    }
  }
  return ids;
}

async function hechosDeLinea(proveedorId: string, textoLinea: string) {
  const [hechos, lineas] = await Promise.all([listarHechos({ proveedorId }), idsLineasDeTexto(proveedorId, textoLinea)]);
  return hechos.filter((hecho) => (hecho.fuenteId != null && lineas.has(hecho.fuenteId)) || coincideTextoLinea(textoLinea, hecho.texto));
}

async function bloqueProveedor(proveedorId: string | null, textoLinea: string | null) {
  if (!proveedorId) {
    return null;
  }
  const [ficha, itemsActivos, coincidencias, archivos, hechosNegocio] = await Promise.all([
    fichaProveedorPublica(proveedorId, "lectura"),
    contarCatalogoExterno(proveedorId),
    textoLinea ? coincidenciasCatalogoExterno(proveedorId, textoLinea) : Promise.resolve([]),
    listarArchivosProveedor(proveedorId),
    listarHechosNegocio({ proveedorId }),
  ]);
  return {
    fuente: "proveedores" as const,
    id: ficha.id,
    nombre: ficha.nombre,
    notas: ficha.notas,
    tieneCredito: ficha.tieneCredito,
    diasCredito: ficha.diasCredito,
    formaPago: ficha.formaPago,
    calendario: ficha.calendario,
    contactos: ficha.contactos.map((contacto) => ({
      nombre: contacto.nombre,
      rol: contacto.rol,
      principal: contacto.principal,
      lineasMarcas: contacto.lineasMarcas,
    })),
    catalogoExterno: {
      fuente: "catalogo_externo_proveedor" as const,
      itemsActivos,
      coincidencias: coincidencias.map((item) => ({
        id: item.id,
        codigoProveedor: item.codigoProveedor,
        nombre: item.nombre,
        presentacion: item.presentacion,
        precioLista: item.precioLista,
        productoId: item.productoId,
      })),
    },
    archivosProveedor: {
      fuente: "archivos_proveedor" as const,
      items: archivos.map((archivo) => ({
        id: archivo.id,
        filename: archivo.filename,
        mime: archivo.mime,
        tipo: archivo.tipo,
        nota: archivo.nota,
        creadoEn: archivo.creadoEn,
      })),
    },
    hechosNegocio: { fuente: "hechos_negocio" as const, items: hechosNegocio },
  };
}

const VACIO_SIN_PRODUCTO = {
  producto: null,
  existencia: null,
  ultimoConteo: null,
  movimientos: { fuente: "existencias_movimientos" as const, items: [] as [] },
  proveedores: { fuente: "producto_proveedor" as const, items: [] as [] },
  fotosInternas: { fuente: "producto_fotos_internas" as const, items: [] as [] },
  sugerido: null,
  hechosNegocio: { fuente: "hechos_negocio" as const, items: [] as [] },
};

async function contextoSinProducto(proveedorId: string, textoLinea: string) {
  const [preguntas, hechos] = await Promise.all([preguntasDeProveedor(proveedorId, textoLinea), hechosDeLinea(proveedorId, textoLinea)]);
  return {
    ...VACIO_SIN_PRODUCTO,
    preguntasAbiertas: { fuente: "factura_preguntas" as const, items: preguntas },
    hechos: { fuente: "hechos" as const, items: hechos },
  };
}

async function contextoDeProveedor(proveedorId: string) {
  const hechos = await listarHechos({ proveedorId, soloSujetoProveedor: true });
  return {
    ...VACIO_SIN_PRODUCTO,
    preguntasAbiertas: { fuente: "factura_preguntas" as const, items: [] },
    hechos: { fuente: "hechos" as const, items: hechos },
  };
}

export async function leerContexto(consulta: ConsultaContexto) {
  const proveedorId = consulta.proveedor ? await resolverProveedor(consulta.proveedor) : null;
  let productoId: string | null = null;
  if (consulta.producto) {
    productoId = await resolverProductoClave(consulta.producto);
  } else if (proveedorId && consulta.texto) {
    productoId = await resolverPorAlias(proveedorId, consulta.texto);
  }
  const cuerpo = productoId
    ? await contextoDeProducto(productoId, proveedorId)
    : proveedorId && consulta.texto
      ? await contextoSinProducto(proveedorId, consulta.texto)
      : proveedorId
        ? await contextoDeProveedor(proveedorId)
        : null;
  if (!cuerpo) {
    throw new FichaError("Manda producto o proveedor");
  }
  return {
    entrada: { ...consulta, proveedor: proveedorId },
    proveedor: await bloqueProveedor(proveedorId, consulta.texto),
    ...cuerpo,
  };
}
