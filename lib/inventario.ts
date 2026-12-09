import { actualizarCostoRecepcion, guardarFotoProducto, prepararFoto, registrarCambios, resolverProductoId } from "@/lib/fichas";
import {
  aplicarDelta,
  cerrarConteo,
  deltaMovimiento,
  esEsquemaPendiente,
  FichaError,
  lineaRestaStock,
  redondear,
  unidadesContadas,
  type TipoMovimiento,
  type UbicacionConteo,
} from "@/lib/fichas-shared";
import { todayDayKey } from "@/lib/local-day";
import { getSupabaseAdminClient } from "@/lib/supabase";

const TIENDA = "quick";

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

type MovimientoGuardado = {
  id: string;
  cantidad: number;
  cantidadFijada: number | null;
  tipo: string;
};

async function existenciaDe(productoId: string): Promise<number | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("products").select("existencia").eq("id", productoId).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese producto", 404);
  }
  return num(data.existencia);
}

async function movimientoPorClave(idempotencia: string): Promise<MovimientoGuardado | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("existencias_movimientos")
    .select("id, cantidad, cantidad_fijada, tipo")
    .eq("idempotencia", idempotencia)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data?.id) {
    return null;
  }
  return {
    id: String(data.id),
    cantidad: num(data.cantidad) ?? 0,
    cantidadFijada: num(data.cantidad_fijada),
    tipo: String(data.tipo),
  };
}

async function escribirExistencia(productoId: string, existencia: number | null, contado: boolean) {
  const supabase = getSupabaseAdminClient();
  const payload: Record<string, unknown> = { existencia };
  if (contado) {
    payload.existencia_contada_en = new Date().toISOString();
  }
  const { error } = await supabase.from("products").update(payload).eq("id", productoId);
  if (error) {
    throw error;
  }
}

/**
 * Un movimiento con la misma idempotencia y la misma cantidad no vuelve a mover la existencia.
 * Si la cantidad cambió, se reemplaza el delta.
 */
export async function aplicarMovimiento(input: {
  productoId: string;
  tipo: TipoMovimiento;
  delta: number;
  fijada: number | null;
  idempotencia: string;
  grupo: string | null;
  refTipo: string;
  refId: string;
  actor: string;
  notas: string | null;
}): Promise<{ estado: "crear" | "igual" | "reemplazar"; existencia: number | null }> {
  const previo = await movimientoPorClave(input.idempotencia);
  const actual = await existenciaDe(input.productoId);
  const fija = input.tipo === "conteo" || input.tipo === "ajuste";
  if (previo) {
    const igual = fija ? previo.cantidadFijada === input.fijada : Math.abs(previo.cantidad - input.delta) < 0.0005;
    if (igual) {
      return { estado: "igual", existencia: actual };
    }
  }
  let existencia: number | null;
  if (fija) {
    existencia = input.fijada;
  } else {
    const aplicado = aplicarDelta(actual, previo ? { cantidad: previo.cantidad } : null, input.delta);
    existencia = aplicado.stock;
  }
  const supabase = getSupabaseAdminClient();
  const row = {
    producto_id: input.productoId,
    tipo: input.tipo,
    cantidad: fija ? redondear((input.fijada ?? 0) - (actual ?? 0), 3) : input.delta,
    cantidad_fijada: input.fijada,
    existencia_despues: existencia,
    ref_tipo: input.refTipo,
    ref_id: input.refId,
    grupo: input.grupo,
    idempotencia: input.idempotencia,
    actor: input.actor,
    notas: input.notas,
  };
  if (previo) {
    const { error } = await supabase.from("existencias_movimientos").update(row).eq("id", previo.id);
    if (error) {
      throw error;
    }
  } else {
    const { error } = await supabase.from("existencias_movimientos").insert(row);
    if (error) {
      if (error.code === "23505") {
        return { estado: "igual", existencia: actual };
      }
      throw error;
    }
  }
  await escribirExistencia(input.productoId, existencia, input.tipo === "conteo");
  if (fija || input.tipo === "merma" || input.tipo === "consumo_interno" || input.tipo === "devolucion") {
    await registrarCambios("inventario", input.productoId, input.actor, { existencia: actual, tipo: previo?.tipo ?? null }, { existencia, tipo: input.tipo, delta: input.delta });
  }
  return { estado: previo ? "reemplazar" : "crear", existencia };
}

export async function abrirConteo(actor: string, notas: string | null) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("inventario_sesiones")
    .insert({ abierto_por: actor, notas, estado: "abierta" })
    .select("id, estado, abierto_por, abierto_en, notas")
    .single();
  if (error || !data) {
    throw error ?? new FichaError("No pudimos abrir el conteo");
  }
  return {
    id: String(data.id),
    estado: String(data.estado),
    abiertoPor: String(data.abierto_por),
    abiertoEn: String(data.abierto_en),
    notas: text(data.notas),
  };
}

async function sesionAbierta(id: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("inventario_sesiones").select("id, estado").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese conteo", 404);
  }
  if (data.estado !== "abierta") {
    throw new FichaError("Ese conteo ya está cerrado");
  }
  return data;
}

export async function agregarLineaConteo(sesionId: string, body: Record<string, unknown>, actor: string) {
  await sesionAbierta(sesionId);
  const productoId = typeof body.productoId === "string" ? body.productoId.trim() : "";
  if (!productoId) {
    throw new FichaError("Manda productoId");
  }
  const idProducto = await resolverProductoId(productoId);
  const ubicacion = typeof body.ubicacion === "string" ? body.ubicacion.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "") : "";
  if (ubicacion !== "almacen" && ubicacion !== "gondola" && ubicacion !== "nevera") {
    throw new FichaError("La ubicación tiene que ser almacen, gondola o nevera");
  }
  const presentacionId = typeof body.presentacionId === "string" && body.presentacionId.trim() ? body.presentacionId.trim() : null;
  let unidadesPorCaja = num(body.unidadesPorCaja);
  if (presentacionId && unidadesPorCaja == null) {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from("producto_presentaciones").select("unidades, producto_id").eq("id", presentacionId).maybeSingle();
    if (error) {
      throw error;
    }
    if (!data || data.producto_id !== idProducto) {
      throw new FichaError("La presentación no es de ese producto");
    }
    unidadesPorCaja = num(data.unidades);
  }
  const cantidad = unidadesContadas({
    cantidad: num(body.cantidad),
    cajas: num(body.cajas),
    sueltas: num(body.sueltas),
    unidadesPorCaja,
  });
  let fotoId = typeof body.fotoId === "string" && body.fotoId.trim() ? body.fotoId.trim() : null;
  if (!fotoId && typeof body.fotoBase64 === "string" && body.fotoBase64.trim()) {
    const preparada = prepararFoto(body.fotoBase64, typeof body.mime === "string" ? body.mime : null);
    const tipo = typeof body.tipoFoto === "string" ? body.tipoFoto : "estante";
    const guardada = await guardarFotoProducto(
      idProducto,
      { ...preparada, tipo, fecha: todayDayKey(), nombre: "conteo" },
      actor
    );
    fotoId = guardada.foto.id;
  }
  const contadoPor = text(body.contadoPor) ?? actor;
  const supabase = getSupabaseAdminClient();
  const { data: previa, error: previaError } = await supabase
    .from("inventario_sesion_lineas")
    .select("id")
    .eq("sesion_id", sesionId)
    .eq("producto_id", idProducto)
    .eq("ubicacion", ubicacion)
    .maybeSingle();
  if (previaError) {
    throw previaError;
  }
  const row = {
    sesion_id: sesionId,
    producto_id: idProducto,
    ubicacion: ubicacion as UbicacionConteo,
    cantidad,
    presentacion_id: presentacionId,
    cajas: num(body.cajas),
    sueltas: num(body.sueltas),
    foto_id: fotoId,
    contado_por: contadoPor,
  };
  const escrito = previa?.id
    ? await supabase.from("inventario_sesion_lineas").update(row).eq("id", previa.id).select("id, cantidad, ubicacion, contado_por, foto_id").single()
    : await supabase.from("inventario_sesion_lineas").insert(row).select("id, cantidad, ubicacion, contado_por, foto_id").single();
  if (escrito.error || !escrito.data) {
    throw escrito.error ?? new FichaError("No pudimos guardar la línea del conteo");
  }
  return {
    id: String(escrito.data.id),
    productoId: idProducto,
    ubicacion: String(escrito.data.ubicacion),
    cantidad: num(escrito.data.cantidad),
    contadoPor: String(escrito.data.contado_por),
    fotoId: text(escrito.data.foto_id),
    actualizada: Boolean(previa?.id),
  };
}

export async function cerrarConteoSesion(sesionId: string, actor: string) {
  const supabase = getSupabaseAdminClient();
  const { data: sesion, error: sesionError } = await supabase.from("inventario_sesiones").select("id, estado").eq("id", sesionId).maybeSingle();
  if (sesionError) {
    throw sesionError;
  }
  if (!sesion) {
    throw new FichaError("No encontramos ese conteo", 404);
  }
  if (sesion.estado === "cerrada") {
    return { id: sesionId, estado: "cerrada", repetido: true, ajustes: [] as Array<Record<string, unknown>> };
  }
  const { data: lineas, error: lineasError } = await supabase
    .from("inventario_sesion_lineas")
    .select("producto_id, cantidad")
    .eq("sesion_id", sesionId);
  if (lineasError) {
    throw lineasError;
  }
  const sumas = new Map<string, number>();
  for (const linea of lineas ?? []) {
    const productoId = String(linea.producto_id);
    sumas.set(productoId, redondear((sumas.get(productoId) ?? 0) + (num(linea.cantidad) ?? 0), 3));
  }
  const ajustes = [];
  const fecha = todayDayKey();
  for (const [productoId, contada] of Array.from(sumas.entries())) {
    const teorica = await existenciaDe(productoId);
    const cerrado = cerrarConteo(teorica, contada);
    const aplicado = await aplicarMovimiento({
      productoId,
      tipo: "conteo",
      delta: cerrado.diferencia,
      fijada: cerrado.existencia,
      idempotencia: `conteo:${sesionId}:${productoId}`,
      grupo: `conteo:${sesionId}`,
      refTipo: "conteo",
      refId: sesionId,
      actor,
      notas: `diferencia ${cerrado.diferencia}`,
    });
    const conteo = await supabase.from("inventario_conteos").upsert(
      { tienda: TIENDA, fecha, product_id: productoId, cantidad: cerrado.existencia, origen: "conteo" },
      { onConflict: "tienda,fecha,product_id" }
    );
    if (conteo.error && !esEsquemaPendiente(conteo.error)) {
      throw conteo.error;
    }
    ajustes.push({
      productoId,
      teorica: teorica == null ? null : cerrado.teorica,
      contada: cerrado.existencia,
      diferencia: cerrado.diferencia,
      estado: aplicado.estado,
    });
  }
  const { error } = await supabase
    .from("inventario_sesiones")
    .update({ estado: "cerrada", cerrado_por: actor, cerrado_en: new Date().toISOString() })
    .eq("id", sesionId);
  if (error) {
    throw error;
  }
  return { id: sesionId, estado: "cerrada", repetido: false, ajustes };
}

export async function listarMovimientos(filtro: { productoId?: string; desde?: string; hasta?: string }) {
  const supabase = getSupabaseAdminClient();
  let query = supabase.from("existencias_movimientos").select("id, producto_id, tipo, cantidad, cantidad_fijada, existencia_despues, ref_tipo, ref_id, actor, notas, creado_en, products(nombre)").order("creado_en", { ascending: false }).limit(500);
  if (filtro.productoId) {
    query = query.eq("producto_id", filtro.productoId);
  }
  if (filtro.desde) {
    query = query.gte("creado_en", `${filtro.desde}T00:00:00.000Z`);
  }
  if (filtro.hasta) {
    query = query.lte("creado_en", `${filtro.hasta}T23:59:59.999Z`);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return (data ?? []).map(mapMovimiento);
}

function mapMovimiento(row: Record<string, unknown>) {
  const producto = Array.isArray(row.products) ? row.products[0] : row.products;
  const tipo = String(row.tipo);
  return {
    id: String(row.id),
    productoId: String(row.producto_id),
    productoNombre: producto && typeof producto === "object" && "nombre" in producto ? text((producto as { nombre?: unknown }).nombre) : null,
    tipo: tipo === "consumo_interno" ? "consumoInterno" : tipo,
    cantidad: num(row.cantidad),
    cantidadFijada: num(row.cantidad_fijada),
    existenciaDespues: num(row.existencia_despues),
    refTipo: text(row.ref_tipo),
    refId: text(row.ref_id),
    actor: text(row.actor),
    notas: text(row.notas),
    creadoEn: text(row.creado_en),
  };
}

export async function listarExistencias(filtro: { q?: string; proveedorId?: string; bajoMinimo?: boolean }) {
  const supabase = getSupabaseAdminClient();
  let idsProveedor: string[] | null = null;
  if (filtro.proveedorId) {
    const { data, error } = await supabase.from("producto_proveedor").select("producto_id").eq("proveedor_id", filtro.proveedorId).eq("activo", true).limit(1000);
    if (error) {
      throw error;
    }
    idsProveedor = (data ?? []).map((row) => String(row.producto_id));
    if (!idsProveedor.length) {
      return [];
    }
  }
  let query = supabase
    .from("products")
    .select("id, nombre, codigo_odoo, codigo_barras, existencia, existencia_contada_en, minimo, maximo, punto_reorden")
    .not("existencia", "is", null)
    .order("nombre")
    .limit(200);
  if (idsProveedor) {
    query = query.in("id", idsProveedor);
  }
  const q = (filtro.q ?? "").trim().replace(/[%_,()]/g, " ");
  if (q) {
    query = query.or(`nombre.ilike.%${q}%,codigo_odoo.ilike.%${q}%,codigo_barras.ilike.%${q}%`);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  const productos = (data ?? [])
    .map((row) => ({
      id: String(row.id),
      nombre: String(row.nombre ?? ""),
      codigoOdoo: text(row.codigo_odoo),
      existencia: num(row.existencia),
      contadoEn: text(row.existencia_contada_en),
      minimo: num(row.minimo),
      maximo: num(row.maximo),
      puntoReorden: num(row.punto_reorden),
    }))
    .filter((item) => !filtro.bajoMinimo || (item.minimo != null && item.existencia != null && item.existencia < item.minimo));
  if (!productos.length) {
    return [];
  }
  const { data: movimientos, error: movimientosError } = await supabase
    .from("existencias_movimientos")
    .select("id, producto_id, tipo, cantidad, cantidad_fijada, existencia_despues, ref_tipo, ref_id, actor, notas, creado_en")
    .in("producto_id", productos.map((item) => item.id))
    .order("creado_en", { ascending: false })
    .limit(2000);
  if (movimientosError) {
    throw movimientosError;
  }
  return productos.map((producto) => {
    const desde = producto.contadoEn;
    const suyos = (movimientos ?? [])
      .filter((row) => String(row.producto_id) === producto.id && (!desde || String(row.creado_en) >= desde))
      .slice(0, 50)
      .map((row) => mapMovimiento(row as Record<string, unknown>));
    return { ...producto, movimientos: suyos };
  });
}

export async function registrarMovimientoManual(body: Record<string, unknown>, actor: string) {
  const productoId = typeof body.productoId === "string" ? body.productoId.trim() : "";
  if (!productoId) {
    throw new FichaError("Manda productoId");
  }
  const idProducto = await resolverProductoId(productoId);
  const tipoRaw = typeof body.tipo === "string" ? body.tipo.trim() : "";
  const tipo = (tipoRaw === "consumoInterno" ? "consumo_interno" : tipoRaw) as TipoMovimiento;
  if (!["ajuste", "merma", "consumo_interno", "devolucion"].includes(tipo)) {
    throw new FichaError("El tipo tiene que ser ajuste, merma, consumoInterno o devolucion");
  }
  const cantidad = num(body.cantidad);
  if (cantidad == null || cantidad < 0) {
    throw new FichaError("La cantidad tiene que ser cero o más, en unidades de venta");
  }
  const sentido = body.sentido === "salida" ? "salida" : "entrada";
  const idempotencia = text(body.idempotencia) ?? `${tipo}:${idProducto}:${randomId()}`;
  if (tipo === "ajuste") {
    return aplicarMovimiento({
      productoId: idProducto,
      tipo,
      delta: 0,
      fijada: cantidad,
      idempotencia,
      grupo: null,
      refTipo: "ajuste",
      refId: idempotencia,
      actor,
      notas: text(body.notas),
    });
  }
  const delta = deltaMovimiento(tipo, cantidad, sentido);
  return aplicarMovimiento({
    productoId: idProducto,
    tipo,
    delta,
    fijada: null,
    idempotencia,
    grupo: null,
    refTipo: tipo,
    refId: idempotencia,
    actor,
    notas: text(body.notas),
  });
}

function randomId(): string {
  return Math.random().toString(36).slice(2, 10);
}

export async function aplicarRecepcionFactura(input: {
  facturaId: string;
  proveedorId: string | null;
  cuando: string;
  actor: string;
  lineas: Array<{
    id: string;
    productoId: string | null;
    recepcion: string;
    cantidadRecibida: number | null;
    costoUnitario: number | null;
  }>;
}): Promise<void> {
  try {
    const activas = new Set(input.lineas.filter((linea) => linea.productoId && linea.recepcion !== "pendiente").map((linea) => linea.id));
    for (const linea of input.lineas) {
      if (!linea.productoId || linea.recepcion === "pendiente") {
        continue;
      }
      const cantidad = Math.max(0, linea.cantidadRecibida ?? 0);
      await aplicarMovimiento({
        productoId: linea.productoId,
        tipo: "recepcion",
        delta: cantidad,
        fijada: null,
        idempotencia: `recepcion:${linea.id}`,
        grupo: `factura:${input.facturaId}`,
        refTipo: "factura_linea",
        refId: linea.id,
        actor: input.actor,
        notas: linea.recepcion,
      });
      if (input.proveedorId && cantidad > 0 && linea.recepcion !== "regalo") {
        await actualizarCostoRecepcion(linea.productoId, input.proveedorId, linea.costoUnitario, input.cuando);
      }
    }
    const supabase = getSupabaseAdminClient();
    const previos = await supabase.from("existencias_movimientos").select("id, producto_id, ref_id, cantidad").eq("grupo", `factura:${input.facturaId}`);
    if (previos.error) {
      if (esEsquemaPendiente(previos.error)) {
        return;
      }
      throw previos.error;
    }
    for (const row of previos.data ?? []) {
      const refId = text(row.ref_id);
      if (!refId || activas.has(refId) || (num(row.cantidad) ?? 0) === 0) {
        continue;
      }
      await aplicarMovimiento({
        productoId: String(row.producto_id),
        tipo: "recepcion",
        delta: 0,
        fijada: null,
        idempotencia: `recepcion:${refId}`,
        grupo: `factura:${input.facturaId}`,
        refTipo: "factura_linea",
        refId,
        actor: input.actor,
        notas: "pendiente",
      });
    }
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
}

export async function aplicarVentasPos(tienda: string, sesionOdooId: number): Promise<{ aplicadas: number; iguales: number; sinMatch: number }> {
  const supabase = getSupabaseAdminClient();
  const sesion = await supabase.from("pos_sesiones").select("id").eq("tienda", tienda).eq("odoo_id", sesionOdooId).maybeSingle();
  if (sesion.error) {
    throw sesion.error;
  }
  if (!sesion.data?.id) {
    return { aplicadas: 0, iguales: 0, sinMatch: 0 };
  }
  const ordenes = await supabase.from("pos_ordenes").select("id").eq("sesion_id", sesion.data.id);
  if (ordenes.error) {
    throw ordenes.error;
  }
  const ordenIds = (ordenes.data ?? []).map((row) => row.id);
  if (!ordenIds.length) {
    return { aplicadas: 0, iguales: 0, sinMatch: 0 };
  }
  const lineas = await supabase.from("pos_orden_lineas").select("odoo_id, product_id, cantidad, es_devolucion, match_estado, tienda").in("orden_id", ordenIds);
  if (lineas.error) {
    throw lineas.error;
  }
  let aplicadas = 0;
  let iguales = 0;
  let sinMatch = 0;
  const vistos = new Set<string>();
  for (const linea of lineas.data ?? []) {
    const productId = text(linea.product_id);
    const match = String(linea.match_estado ?? "");
    if (!lineaRestaStock({ productId, match })) {
      sinMatch += 1;
      continue;
    }
    const odooId = String(linea.odoo_id);
    vistos.add(odooId);
    const cantidad = Math.abs(num(linea.cantidad) ?? 0);
    const devolucion = linea.es_devolucion === true;
    const delta = devolucion ? cantidad : -cantidad;
    const resultado = await aplicarMovimiento({
      productoId: productId as string,
      tipo: devolucion ? "devolucion" : "venta",
      delta,
      fijada: null,
      idempotencia: `pos:${tienda}:${odooId}`,
      grupo: `pos:${tienda}:${sesionOdooId}`,
      refTipo: "pos_linea",
      refId: odooId,
      actor: "pos",
      notas: null,
    });
    if (resultado.estado === "igual") {
      iguales += 1;
    } else {
      aplicadas += 1;
    }
  }
  const previos = await supabase.from("existencias_movimientos").select("producto_id, ref_id, cantidad").eq("grupo", `pos:${tienda}:${sesionOdooId}`);
  if (previos.error) {
    throw previos.error;
  }
  for (const row of previos.data ?? []) {
    const refId = text(row.ref_id);
    if (!refId || vistos.has(refId) || (num(row.cantidad) ?? 0) === 0) {
      continue;
    }
    await aplicarMovimiento({
      productoId: String(row.producto_id),
      tipo: "venta",
      delta: 0,
      fijada: null,
      idempotencia: `pos:${tienda}:${refId}`,
      grupo: `pos:${tienda}:${sesionOdooId}`,
      refTipo: "pos_linea",
      refId,
      actor: "pos",
      notas: "linea retirada",
    });
  }
  return { aplicadas, iguales, sinMatch };
}
