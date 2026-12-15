import { publishAgentEvent } from "@/lib/agent-events";
import { agruparDuplicados, leerAplicarFusion, normalizarBarras, type GrupoDuplicado, type ProductoParaDuplicado } from "@/lib/duplicados-shared";
import { esEsquemaPendiente, FichaError, restarDias } from "@/lib/fichas-shared";
import { registrarCambios, resolverProductoId } from "@/lib/fichas";
import { fraseFusion } from "@/lib/hechos-shared";
import { reasignarHechosProducto, registrarHecho } from "@/lib/hechos";
import { reconciliarExistencia } from "@/lib/inventario";
import { todayDayKey } from "@/lib/local-day";
import { getSupabaseAdminClient } from "@/lib/supabase";

const PAGINA = 1000;

type ProductoRow = {
  id: string;
  nombre: string | null;
  codigo_odoo: string | null;
  codigo_barras: string | null;
  existencia: number | null;
  activo: boolean | null;
  fusionado_en: string | null;
};

function num(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function textos(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === "string" && item.trim().length > 0);
}

async function paginar<T>(leer: (desde: number) => PromiseLike<{ data: T[] | null; error: { message: string } | null }>): Promise<T[]> {
  const filas: T[] = [];
  let desde = 0;
  for (;;) {
    const { data, error } = await leer(desde);
    if (error) {
      throw error;
    }
    const pagina = data ?? [];
    filas.push(...pagina);
    if (pagina.length < PAGINA) {
      return filas;
    }
    desde += PAGINA;
  }
}

async function cargarProductos(): Promise<ProductoParaDuplicado[]> {
  const supabase = getSupabaseAdminClient();
  const [productos, barras, presentaciones, ventas] = await Promise.all([
    paginar<ProductoRow>((desde) =>
      supabase
        .from("products")
        .select("id, nombre, codigo_odoo, codigo_barras, existencia, activo, fusionado_en")
        .order("id")
        .range(desde, desde + PAGINA - 1)
    ),
    paginar<{ producto_id: string; codigo: string }>((desde) =>
      supabase.from("producto_codigos_barras").select("producto_id, codigo").range(desde, desde + PAGINA - 1)
    ),
    paginar<{ producto_id: string; codigo_barras: string | null }>((desde) =>
      supabase.from("producto_presentaciones").select("producto_id, codigo_barras").not("codigo_barras", "is", null).range(desde, desde + PAGINA - 1)
    ),
    ventasRecientes(),
  ]);
  const extras = new Map<string, string[]>();
  const sumar = (productoId: string, codigo: string | null) => {
    const barrasCodigo = normalizarBarras(codigo);
    if (!barrasCodigo) {
      return;
    }
    const lista = extras.get(productoId) ?? [];
    if (!lista.includes(barrasCodigo)) {
      lista.push(barrasCodigo);
    }
    extras.set(productoId, lista);
  };
  for (const row of barras) {
    sumar(String(row.producto_id), row.codigo);
  }
  for (const row of presentaciones) {
    sumar(String(row.producto_id), row.codigo_barras);
  }
  return productos
    .filter((row) => !row.fusionado_en)
    .map((row) => ({
      id: String(row.id),
      nombre: String(row.nombre ?? ""),
      codigoOdoo: text(row.codigo_odoo),
      codigoBarras: text(row.codigo_barras),
      codigos: extras.get(String(row.id)) ?? [],
      stock: num(row.existencia),
      ventas30: ventas.get(String(row.id)) ?? 0,
      activo: row.activo !== false,
    }));
}

async function ventasRecientes(): Promise<Map<string, number>> {
  const supabase = getSupabaseAdminClient();
  const desde = restarDias(todayDayKey(), 29);
  const totales = new Map<string, number>();
  const filas = await paginar<{ product_id: string | null; unidades: number | null }>((inicio) =>
    supabase
      .from("resumen_producto_dia")
      .select("product_id, unidades")
      .gte("fecha", desde)
      .not("product_id", "is", null)
      .range(inicio, inicio + PAGINA - 1)
  );
  for (const row of filas) {
    if (!row.product_id) {
      continue;
    }
    const id = String(row.product_id);
    totales.set(id, (totales.get(id) ?? 0) + Math.abs(num(row.unidades) ?? 0));
  }
  return totales;
}

export async function listarDuplicadosSospechosos(): Promise<{ grupos: GrupoDuplicado[]; total: number }> {
  try {
    const grupos = agruparDuplicados(await cargarProductos());
    return { grupos: grupos.slice(0, 100), total: grupos.length };
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      throw new FichaError("Falta aplicar la migración de duplicados.", 500);
    }
    throw error;
  }
}

type ResumenFusion = {
  aplicar: boolean;
  productoId: string;
  duplicados: string[];
  aliasOdoo: string[];
  mueve: {
    movimientos: number;
    lineasFactura: number;
    presentaciones: number;
    fotos: number;
    fotosInternas: number;
    proveedores: number;
    ventasPos: number;
  };
};

async function contar(tabla: string, columna: string, id: string): Promise<number> {
  const supabase = getSupabaseAdminClient();
  const { count, error } = await supabase.from(tabla).select("id", { count: "exact", head: true }).eq(columna, id);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return 0;
    }
    throw error;
  }
  return count ?? 0;
}

async function resumenDe(queda: string, duplicados: string[]): Promise<ResumenFusion> {
  const mueve = { movimientos: 0, lineasFactura: 0, presentaciones: 0, fotos: 0, fotosInternas: 0, proveedores: 0, ventasPos: 0 };
  const alias = new Set<string>();
  const supabase = getSupabaseAdminClient();
  for (const id of duplicados) {
    mueve.movimientos += await contar("existencias_movimientos", "producto_id", id);
    mueve.lineasFactura += await contar("factura_lineas", "producto_id", id);
    mueve.presentaciones += await contar("producto_presentaciones", "producto_id", id);
    mueve.fotos += await contar("producto_fotos", "producto_id", id);
    mueve.fotosInternas += await contar("producto_fotos_internas", "producto_id", id);
    mueve.proveedores += await contar("producto_proveedor", "producto_id", id);
    mueve.ventasPos += await contar("pos_orden_lineas", "product_id", id);
    const producto = await supabase.from("products").select("codigo_odoo").eq("id", id).maybeSingle();
    const codigo = text(producto.data?.codigo_odoo);
    if (codigo) {
      alias.add(codigo);
    }
  }
  return { aplicar: false, productoId: queda, duplicados, aliasOdoo: Array.from(alias), mueve };
}

async function resolverDuplicados(queda: string, ids: unknown): Promise<string[]> {
  if (!Array.isArray(ids) || ids.length === 0) {
    throw new FichaError("Manda duplicados con los productos que se fusionan");
  }
  if (ids.length > 20) {
    throw new FichaError("Se fusionan hasta 20 productos a la vez");
  }
  const resueltos: string[] = [];
  for (const item of ids) {
    if (typeof item !== "string" || !item.trim()) {
      throw new FichaError("Cada duplicado tiene que ser un id o un código de Odoo");
    }
    const id = await resolverProductoId(item.trim());
    if (id === queda) {
      throw new FichaError("El producto que queda no puede estar en duplicados");
    }
    if (!resueltos.includes(id)) {
      resueltos.push(id);
    }
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("products").select("id, fusionado_en, activo").in("id", [queda, ...resueltos]);
  if (error) {
    throw error;
  }
  const porId = new Map((data ?? []).map((row) => [String(row.id), row]));
  if (porId.get(queda)?.fusionado_en) {
    throw new FichaError("Ese producto ya fue fusionado en otro");
  }
  for (const id of resueltos) {
    if (porId.get(id)?.fusionado_en) {
      throw new FichaError("Uno de los duplicados ya fue fusionado");
    }
  }
  return resueltos;
}

async function moverPresentaciones(desde: string, hacia: string): Promise<number> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("producto_presentaciones").select("id, proveedor_id, presentacion").eq("producto_id", desde);
  if (error) {
    throw error;
  }
  let movidas = 0;
  for (const row of data ?? []) {
    let consulta = supabase.from("producto_presentaciones").select("id").eq("producto_id", hacia).eq("presentacion", row.presentacion);
    consulta = row.proveedor_id ? consulta.eq("proveedor_id", row.proveedor_id) : consulta.is("proveedor_id", null);
    const existente = await consulta.maybeSingle();
    if (existente.error) {
      throw existente.error;
    }
    if (existente.data?.id) {
      const queda = String(existente.data.id);
      await supabase.from("producto_proveedor").update({ presentacion_compra_id: queda }).eq("presentacion_compra_id", row.id);
      await supabase.from("inventario_sesion_lineas").update({ presentacion_id: queda }).eq("presentacion_id", row.id);
      await supabase.from("producto_codigos_barras").update({ presentacion_id: queda }).eq("presentacion_id", row.id);
      const borrada = await supabase.from("producto_presentaciones").delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
    } else {
      const movida = await supabase.from("producto_presentaciones").update({ producto_id: hacia }).eq("id", row.id);
      if (movida.error) {
        throw movida.error;
      }
    }
    movidas += 1;
  }
  return movidas;
}

async function moverFotos(tabla: string, bucket: string, desde: string, hacia: string): Promise<number> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from(tabla).select("id, sha256, storage_path").eq("producto_id", desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return 0;
    }
    throw error;
  }
  let movidas = 0;
  for (const row of data ?? []) {
    const existe = await supabase.from(tabla).select("id").eq("producto_id", hacia).eq("sha256", row.sha256).maybeSingle();
    if (existe.error) {
      throw existe.error;
    }
    if (existe.data?.id) {
      const borrada = await supabase.from(tabla).delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
      if (typeof row.storage_path === "string" && row.storage_path) {
        await supabase.storage.from(bucket).remove([row.storage_path]);
      }
    } else {
      const movida = await supabase.from(tabla).update({ producto_id: hacia }).eq("id", row.id);
      if (movida.error) {
        throw movida.error;
      }
    }
    movidas += 1;
  }
  return movidas;
}

async function moverProveedores(desde: string, hacia: string): Promise<number> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_proveedor")
    .select("id, proveedor_id, principal, descripciones_factura, ultimo_costo, ultima_compra_en, codigo_proveedor")
    .eq("producto_id", desde);
  if (error) {
    throw error;
  }
  let movidos = 0;
  for (const row of data ?? []) {
    const destino = await supabase
      .from("producto_proveedor")
      .select("id, principal, descripciones_factura, ultimo_costo, ultima_compra_en, codigo_proveedor")
      .eq("producto_id", hacia)
      .eq("proveedor_id", row.proveedor_id)
      .maybeSingle();
    if (destino.error) {
      throw destino.error;
    }
    if (destino.data?.id) {
      const descripciones = Array.from(new Set([...textos(destino.data.descripciones_factura), ...textos(row.descripciones_factura)]));
      const payload: Record<string, unknown> = { descripciones_factura: descripciones };
      const llegada = text(row.ultima_compra_en);
      const previa = text(destino.data.ultima_compra_en);
      if (llegada && (!previa || llegada > previa)) {
        payload.ultimo_costo = row.ultimo_costo;
        payload.ultima_compra_en = row.ultima_compra_en;
        if (!text(destino.data.codigo_proveedor) && text(row.codigo_proveedor)) {
          payload.codigo_proveedor = row.codigo_proveedor;
        }
      }
      if (row.principal === true && destino.data.principal !== true) {
        await supabase.from("producto_proveedor").update({ principal: false }).eq("producto_id", hacia);
        payload.principal = true;
      }
      const actualizado = await supabase.from("producto_proveedor").update(payload).eq("id", destino.data.id);
      if (actualizado.error) {
        throw actualizado.error;
      }
      const borrado = await supabase.from("producto_proveedor").delete().eq("id", row.id);
      if (borrado.error) {
        throw borrado.error;
      }
    } else {
      if (row.principal === true) {
        await supabase.from("producto_proveedor").update({ principal: false }).eq("producto_id", hacia).eq("principal", true);
      }
      const movido = await supabase.from("producto_proveedor").update({ producto_id: hacia }).eq("id", row.id);
      if (movido.error) {
        throw movido.error;
      }
    }
    movidos += 1;
  }
  return movidos;
}

async function reasignar(tabla: string, columna: string, desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.from(tabla).update({ [columna]: hacia }).eq(columna, desde);
  if (error && !esEsquemaPendiente(error)) {
    throw error;
  }
}

async function moverLineasDeConteo(desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("inventario_sesion_lineas").select("id, sesion_id, ubicacion, cantidad").eq("producto_id", desde);
  if (error) {
    throw error;
  }
  for (const row of data ?? []) {
    const existe = await supabase
      .from("inventario_sesion_lineas")
      .select("id, cantidad")
      .eq("sesion_id", row.sesion_id)
      .eq("producto_id", hacia)
      .eq("ubicacion", row.ubicacion)
      .maybeSingle();
    if (existe.error) {
      throw existe.error;
    }
    if (existe.data?.id) {
      const a = num(existe.data.cantidad);
      const b = num(row.cantidad);
      const cantidad = a == null ? b : b == null ? a : Math.round((a + b) * 1000) / 1000;
      const actualizada = await supabase.from("inventario_sesion_lineas").update({ cantidad }).eq("id", existe.data.id);
      if (actualizada.error) {
        throw actualizada.error;
      }
      const borrada = await supabase.from("inventario_sesion_lineas").delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
    } else {
      const movida = await supabase.from("inventario_sesion_lineas").update({ producto_id: hacia }).eq("id", row.id);
      if (movida.error) {
        throw movida.error;
      }
    }
  }
}

async function moverPedidos(desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("pedido_compra_lineas").select("id, pedido_id, unidades, cajas").eq("producto_id", desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
  for (const row of data ?? []) {
    const existe = await supabase.from("pedido_compra_lineas").select("id, unidades, cajas").eq("pedido_id", row.pedido_id).eq("producto_id", hacia).maybeSingle();
    if (existe.error) {
      throw existe.error;
    }
    if (existe.data?.id) {
      const unidades = (num(existe.data.unidades) ?? 0) + (num(row.unidades) ?? 0);
      const cajasA = num(existe.data.cajas);
      const cajasB = num(row.cajas);
      const cajas = cajasA == null && cajasB == null ? null : (cajasA ?? 0) + (cajasB ?? 0);
      const actualizada = await supabase.from("pedido_compra_lineas").update({ unidades, cajas }).eq("id", existe.data.id);
      if (actualizada.error) {
        throw actualizada.error;
      }
      const borrada = await supabase.from("pedido_compra_lineas").delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
    } else {
      const movida = await supabase.from("pedido_compra_lineas").update({ producto_id: hacia }).eq("id", row.id);
      if (movida.error) {
        throw movida.error;
      }
    }
  }
}

async function moverAliasFactura(desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("catalogo_alias").select("id, proveedor_id, descripcion_norm").eq("producto_id", desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
  for (const row of data ?? []) {
    let consulta = supabase.from("catalogo_alias").select("id, producto_id").eq("descripcion_norm", row.descripcion_norm).neq("id", row.id);
    consulta = row.proveedor_id ? consulta.eq("proveedor_id", row.proveedor_id) : consulta.is("proveedor_id", null);
    const otro = await consulta.maybeSingle();
    if (otro.error) {
      throw otro.error;
    }
    if (!otro.data?.id) {
      const movido = await supabase.from("catalogo_alias").update({ producto_id: hacia }).eq("id", row.id);
      if (movido.error) {
        throw movido.error;
      }
    } else if (String(otro.data.producto_id) === hacia) {
      const borrado = await supabase.from("catalogo_alias").delete().eq("id", row.id);
      if (borrado.error) {
        throw borrado.error;
      }
    }
  }
}

async function guardarAliasOdoo(hacia: string, codigos: string[]): Promise<void> {
  const supabase = getSupabaseAdminClient();
  for (const codigo of codigos) {
    const previo = await supabase.from("producto_codigos_odoo").select("producto_id").eq("codigo", codigo).maybeSingle();
    if (previo.error) {
      throw previo.error;
    }
    if (previo.data?.producto_id && String(previo.data.producto_id) !== hacia) {
      throw new FichaError(`El código ${codigo} ya es alias de otro producto`, 409);
    }
    if (!previo.data) {
      const creado = await supabase.from("producto_codigos_odoo").insert({ codigo, producto_id: hacia });
      if (creado.error) {
        throw creado.error;
      }
    }
  }
}

async function refrescarRematch(): Promise<void> {
  const supabase = getSupabaseAdminClient();
  try {
    for (let vuelta = 0; vuelta < 4; vuelta += 1) {
      const { data, error } = await supabase.rpc("procesar_pos_rematch", { p_limite: 500, p_max_fechas: 31 });
      if (error) {
        return;
      }
      const pendientes = data && typeof data === "object" && "pendientes" in data ? Number((data as { pendientes?: unknown }).pendientes) : 0;
      if (!pendientes) {
        return;
      }
    }
  } catch {
    // El update directo ya dejó las líneas en el producto que queda.
  }
}

async function moverExistencias(desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("inventario_existencias").select("id, tienda, cantidad").eq("producto_id", desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
  for (const row of data ?? []) {
    const existe = await supabase.from("inventario_existencias").select("id, cantidad").eq("producto_id", hacia).eq("tienda", row.tienda).maybeSingle();
    if (existe.error) {
      throw existe.error;
    }
    if (existe.data?.id) {
      const cantidad = (num(existe.data.cantidad) ?? 0) + (num(row.cantidad) ?? 0);
      const actualizada = await supabase.from("inventario_existencias").update({ cantidad }).eq("id", existe.data.id);
      if (actualizada.error) {
        throw actualizada.error;
      }
      const borrada = await supabase.from("inventario_existencias").delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
    } else {
      const movida = await supabase.from("inventario_existencias").update({ producto_id: hacia }).eq("id", row.id);
      if (movida.error) {
        throw movida.error;
      }
    }
  }
}

async function moverConteos(desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("inventario_conteos").select("id, tienda, fecha, cantidad").eq("product_id", desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
  for (const row of data ?? []) {
    const existe = await supabase.from("inventario_conteos").select("id, cantidad").eq("product_id", hacia).eq("tienda", row.tienda).eq("fecha", row.fecha).maybeSingle();
    if (existe.error) {
      throw existe.error;
    }
    if (existe.data?.id) {
      const cantidad = Math.max(num(existe.data.cantidad) ?? 0, num(row.cantidad) ?? 0);
      const actualizada = await supabase.from("inventario_conteos").update({ cantidad }).eq("id", existe.data.id);
      if (actualizada.error) {
        throw actualizada.error;
      }
      const borrada = await supabase.from("inventario_conteos").delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
    } else {
      const movida = await supabase.from("inventario_conteos").update({ product_id: hacia }).eq("id", row.id);
      if (movida.error) {
        throw movida.error;
      }
    }
  }
}

async function moverSugerenciasDeFoto(desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("product_image_suggestions").select("id, status").eq("product_id", desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
  const pendiente = await supabase.from("product_image_suggestions").select("id").eq("product_id", hacia).eq("status", "pending").maybeSingle();
  if (pendiente.error && !esEsquemaPendiente(pendiente.error)) {
    throw pendiente.error;
  }
  for (const row of data ?? []) {
    if (row.status === "pending" && pendiente.data?.id) {
      const borrada = await supabase.from("product_image_suggestions").delete().eq("id", row.id);
      if (borrada.error) {
        throw borrada.error;
      }
      continue;
    }
    const movida = await supabase.from("product_image_suggestions").update({ product_id: hacia }).eq("id", row.id);
    if (movida.error) {
      throw movida.error;
    }
  }
}

async function moverSinRepetir(tabla: string, columna: string, clave: string, desde: string, hacia: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from(tabla).select(`id, ${clave}`).eq(columna, desde);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
  for (const row of data ?? []) {
    const record = row as unknown as Record<string, unknown>;
    const existe = await supabase.from(tabla).select("id").eq(columna, hacia).eq(clave, record[clave]).maybeSingle();
    if (existe.error) {
      throw existe.error;
    }
    if (existe.data?.id) {
      const borrada = await supabase.from(tabla).delete().eq("id", record.id);
      if (borrada.error) {
        throw borrada.error;
      }
    } else {
      const movida = await supabase.from(tabla).update({ [columna]: hacia }).eq("id", record.id);
      if (movida.error) {
        throw movida.error;
      }
    }
  }
}

async function ligarVentasDirecto(hacia: string, desde: string, codigos: string[]): Promise<void> {
  const supabase = getSupabaseAdminClient();
  await supabase.from("pos_orden_lineas").update({ product_id: hacia, match_estado: "match" }).eq("product_id", desde);
  for (const codigo of codigos) {
    await supabase.from("pos_orden_lineas").update({ product_id: hacia, match_estado: "match" }).eq("codigo_odoo", codigo).is("product_id", null);
  }
  await supabase.from("resumen_producto_dia").update({ product_id: hacia }).eq("product_id", desde);
}

export async function fusionarProductos(clave: string, body: Record<string, unknown>, actor: string): Promise<ResumenFusion> {
  const queda = await resolverProductoId(clave);
  const duplicados = await resolverDuplicados(queda, body.duplicados);
  const aplicar = leerAplicarFusion(body.aplicar);
  const preview = await resumenDe(queda, duplicados);
  if (!aplicar) {
    return preview;
  }
  const supabase = getSupabaseAdminClient();
  const origen = await supabase.from("products").select("id, codigo_odoo, activo").in("id", duplicados);
  if (origen.error) {
    throw origen.error;
  }
  const codigos = (origen.data ?? []).map((row) => text(row.codigo_odoo)).filter((codigo): codigo is string => Boolean(codigo));
  const quedaRow = await supabase.from("products").select("codigo_odoo").eq("id", queda).maybeSingle();
  if (quedaRow.error) {
    throw quedaRow.error;
  }
  await guardarAliasOdoo(queda, codigos);
  for (const id of duplicados) {
    const liberado = await supabase.from("products").update({ codigo_odoo: null }).eq("id", id);
    if (liberado.error) {
      throw liberado.error;
    }
  }
  if (!text(quedaRow.data?.codigo_odoo) && codigos[0]) {
    const asignado = await supabase.from("products").update({ codigo_odoo: codigos[0] }).eq("id", queda);
    if (asignado.error) {
      throw asignado.error;
    }
  }
  for (const id of duplicados) {
    await moverPresentaciones(id, queda);
    await moverFotos("producto_fotos", "producto-fotos", id, queda);
    await moverFotos("producto_fotos_internas", "producto-fotos-internas", id, queda);
    await moverProveedores(id, queda);
    await moverAliasFactura(id, queda);
    await moverLineasDeConteo(id, queda);
    await moverPedidos(id, queda);
    await moverExistencias(id, queda);
    await moverConteos(id, queda);
    await reasignarHechosProducto(id, queda);
    await moverSinRepetir("home_coleccion_productos", "product_id", "coleccion_id", id, queda);
    await moverSugerenciasDeFoto(id, queda);
    await reasignar("existencias_movimientos", "producto_id", id, queda);
    await reasignar("factura_lineas", "producto_id", id, queda);
    await reasignar("factura_lineas", "propuesta_producto_id", id, queda);
    await reasignar("producto_codigos_barras", "producto_id", id, queda);
    await reasignar("inventario_movimientos", "producto_id", id, queda);
    await reasignar("order_items", "product_id", id, queda);
    await reasignar("order_items", "producto_reemplazo_id", id, queda);
    await reasignar("ventas_pos_items", "producto_id", id, queda);
    await reasignar("miles_propuesta_productos", "product_id", id, queda);
    await ligarVentasDirecto(queda, id, id === duplicados[0] ? codigos : []);
    await reconciliarExistencia(id);
  }
  await reconciliarExistencia(queda);
  await refrescarRematch();
  for (const id of duplicados) {
    await ligarVentasDirecto(queda, id, codigos);
    const apagado = await supabase.from("products").update({ activo: false, fusionado_en: queda }).eq("id", id);
    if (apagado.error) {
      throw apagado.error;
    }
  }
  await registrarCambios("producto", queda, actor, { fusion: null }, { fusion: duplicados.join(",") });
  await registrarHecho({
    sujetoTipo: "producto",
    sujetoId: queda,
    tipo: "fusion",
    texto: fraseFusion(duplicados),
    fuenteTabla: "products",
    fuenteId: queda,
    actor,
    idempotencia: `fusion:${queda}:${[...duplicados].sort().join(",")}`,
  });
  await publishAgentEvent("producto.actualizado", { id: queda, fusion: duplicados });
  return { ...preview, aplicar: true };
}
