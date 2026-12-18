import { actualizarCostoRecepcion, actualizarFichaProducto, borrarFotoProducto, guardarFotoProducto, prepararFoto, registrarCambios, resolverProductoId, unidadesPresentacionCompra } from "@/lib/fichas";
import { isUuid } from "@/lib/facturas-shared";
import {
  deltaMovimiento,
  diferenciaConteo,
  esEsquemaPendiente,
  existenciaDeMovimientos,
  FichaError,
  lineaRestaStock,
  redondear,
  teoricaAlMomento,
  unidadesContadas,
  unidadesDeRecepcion,
  type LineaConteoEntrada,
  type TipoMovimiento,
  type UbicacionConteo,
} from "@/lib/fichas-shared";
import { publishAgentEvent } from "@/lib/agent-events";
import { registrarHecho } from "@/lib/hechos";
import { fraseConteo, fraseRecepcion } from "@/lib/hechos-shared";
import { todayDayKey } from "@/lib/local-day";
import { getSupabaseAdminClient } from "@/lib/supabase";

const TIENDA = "quick";
export const EXISTENCIAS_PAGE = 200;
export const MOVIMIENTOS_PAGE = 500;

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
  ocurridoEn: string | null;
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
    .select("id, cantidad, cantidad_fijada, tipo, ocurrido_en")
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
    ocurridoEn: text(data.ocurrido_en),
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

async function cantidadesDe(productoId: string): Promise<Array<{ cantidad: number; ocurridoEn: string; id: string }>> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("existencias_movimientos").select("id, cantidad, ocurrido_en, creado_en, idempotencia").eq("producto_id", productoId);
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.idempotencia ?? row.id),
    cantidad: num(row.cantidad) ?? 0,
    ocurridoEn: String(row.ocurrido_en ?? row.creado_en ?? ""),
  }));
}

/**
 * Un movimiento con la misma idempotencia y la misma cantidad no vuelve a mover la existencia.
 * Si la cantidad cambió, se reemplaza el delta. La existencia queda en la suma de los movimientos.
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
  ocurridoEn?: string | null;
}): Promise<{ estado: "crear" | "igual" | "reemplazar"; existencia: number | null }> {
  const previo = await movimientoPorClave(input.idempotencia);
  const actual = await existenciaDe(input.productoId);
  const fija = input.tipo === "ajuste";
  const mismoCuando =
    !input.ocurridoEn ||
    !previo?.ocurridoEn ||
    Math.abs(Date.parse(previo.ocurridoEn) - Date.parse(input.ocurridoEn)) < 2000;
  if (previo) {
    const igual = fija ? previo.cantidadFijada === input.fijada : Math.abs(previo.cantidad - input.delta) < 0.0005;
    if (igual && mismoCuando) {
      if (actual == null) {
        const suma = existenciaDeMovimientos((await cantidadesDe(input.productoId)).map((item) => item.cantidad));
        await escribirExistencia(input.productoId, suma, false);
        return { estado: "igual", existencia: suma };
      }
      return { estado: "igual", existencia: actual };
    }
  }
  const otros = (await cantidadesDe(input.productoId)).filter((item) => item.id !== input.idempotencia);
  const cantidad = fija ? redondear((input.fijada ?? 0) - existenciaDeMovimientos(otros.map((item) => item.cantidad)), 3) : input.delta;
  const existencia = existenciaDeMovimientos([...otros.map((item) => item.cantidad), cantidad]);
  const supabase = getSupabaseAdminClient();
  const row = {
    producto_id: input.productoId,
    tipo: input.tipo,
    cantidad,
    cantidad_fijada: input.fijada,
    existencia_despues: existencia,
    ref_tipo: input.refTipo,
    ref_id: input.refId,
    grupo: input.grupo,
    idempotencia: input.idempotencia,
    actor: input.actor,
    notas: input.notas,
    ocurrido_en: input.ocurridoEn ?? new Date().toISOString(),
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
  let existenciaFinal = existencia;
  if (input.tipo !== "conteo") {
    const desde = previo && !mismoCuando ? null : input.ocurridoEn ?? new Date().toISOString();
    existenciaFinal = await reajustarConteosPosteriores(input.productoId, desde);
  }
  if (fija || input.tipo === "conteo" || input.tipo === "merma" || input.tipo === "consumo_interno" || input.tipo === "devolucion") {
    await registrarCambios("inventario", input.productoId, input.actor, { existencia: actual, tipo: previo?.tipo ?? null }, { existencia: existenciaFinal, tipo: input.tipo, delta: cantidad });
  }
  return { estado: previo ? "reemplazar" : "crear", existencia: existenciaFinal };
}

/** Una venta o recepción anterior a un conteo cambia el teórico de ese conteo. El ajuste se recalcula para que las ventas posteriores sigan restando encima. */
async function reajustarConteosPosteriores(productoId: string, desdeIso: string | null): Promise<number> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("existencias_movimientos")
    .select("id, idempotencia, ocurrido_en, creado_en, cantidad, cantidad_fijada")
    .eq("producto_id", productoId)
    .eq("tipo", "conteo");
  if (error) {
    throw error;
  }
  const desde = desdeIso ? Date.parse(desdeIso) : Number.NEGATIVE_INFINITY;
  for (const row of data ?? []) {
    const cuando = String(row.ocurrido_en ?? row.creado_en ?? "");
    const momento = Date.parse(cuando);
    if (Number.isNaN(momento) || momento < desde) {
      continue;
    }
    const fijada = num(row.cantidad_fijada);
    if (fijada == null) {
      continue;
    }
    const idempotencia = String(row.idempotencia ?? "");
    const movimientos = await cantidadesDe(productoId);
    const teorica = teoricaAlMomento(movimientos, cuando, idempotencia);
    const delta = redondear(fijada - teorica, 3);
    if (Math.abs(delta - (num(row.cantidad) ?? 0)) < 0.0005) {
      continue;
    }
    const { error: updateError } = await supabase.from("existencias_movimientos").update({ cantidad: delta }).eq("id", row.id);
    if (updateError) {
      throw updateError;
    }
  }
  const suma = existenciaDeMovimientos((await cantidadesDe(productoId)).map((item) => item.cantidad));
  await escribirExistencia(productoId, suma, false);
  return suma;
}

export async function abrirConteo(actor: string, notas: string | null, contadoEn: string | null = null) {
  const supabase = getSupabaseAdminClient();
  const cuando = contadoEn ?? new Date().toISOString();
  const { data, error } = await supabase
    .from("inventario_sesiones")
    .insert({ abierto_por: actor, notas, estado: "abierta", contado_en: cuando })
    .select("id, estado, abierto_por, abierto_en, notas, contado_en")
    .single();
  if (error || !data) {
    throw error ?? new FichaError("No pudimos abrir el conteo");
  }
  return {
    id: String(data.id),
    estado: String(data.estado),
    abiertoPor: String(data.abierto_por),
    abiertoEn: String(data.abierto_en),
    contadoEn: text(data.contado_en) ?? cuando,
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
  if (ubicacion !== "almacen" && ubicacion !== "gondola" && ubicacion !== "nevera" && ubicacion !== "anaquel" && ubicacion !== "deposito") {
    throw new FichaError("La ubicación tiene que ser anaquel, deposito, almacen, gondola o nevera");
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
  const sinContar = (ubicacion === "anaquel" || ubicacion === "deposito") && (body.cantidad == null || body.cantidad === "");
  const cantidad = sinContar
    ? null
    : unidadesContadas({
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

const UBICACIONES_NUEVAS = new Set(["anaquel", "deposito"]);

type PreviewLinea = {
  productoId: string;
  anaquel: number | null;
  deposito: number | null;
  teorica: number;
  contada: number | null;
  diferencia: number | null;
  aplica: boolean;
  motivo: string | null;
};

async function evaluarConteo(sesionId: string, contadoEn: string): Promise<PreviewLinea[]> {
  const supabase = getSupabaseAdminClient();
  const { data: lineas, error } = await supabase.from("inventario_sesion_lineas").select("producto_id, ubicacion, cantidad").eq("sesion_id", sesionId);
  if (error) {
    throw error;
  }
  const porProducto = new Map<string, Array<{ ubicacion: string; cantidad: number | null }>>();
  for (const linea of lineas ?? []) {
    const productoId = String(linea.producto_id);
    const lista = porProducto.get(productoId) ?? [];
    lista.push({ ubicacion: String(linea.ubicacion), cantidad: num(linea.cantidad) });
    porProducto.set(productoId, lista);
  }
  const preview: PreviewLinea[] = [];
  for (const [productoId, ubicaciones] of Array.from(porProducto.entries())) {
    const movimientos = await cantidadesDe(productoId);
    const teorica = teoricaAlMomento(movimientos, contadoEn, `conteo:${sesionId}:${productoId}`);
    const usaAnaquel = ubicaciones.some((item) => UBICACIONES_NUEVAS.has(item.ubicacion));
    if (usaAnaquel) {
      const anaquel = ubicaciones.find((item) => item.ubicacion === "anaquel")?.cantidad ?? null;
      const deposito = ubicaciones.find((item) => item.ubicacion === "deposito")?.cantidad ?? null;
      const decision = diferenciaConteo({ teorica, anaquel, deposito });
      preview.push({ productoId, anaquel, deposito, teorica, contada: decision.contada, diferencia: decision.diferencia, aplica: decision.aplica, motivo: decision.motivo });
      continue;
    }
    const contada = redondear(
      ubicaciones.reduce((total, item) => total + (item.cantidad ?? 0), 0),
      3
    );
    preview.push({
      productoId,
      anaquel: null,
      deposito: null,
      teorica,
      contada,
      diferencia: redondear(contada - teorica, 3),
      aplica: true,
      motivo: null,
    });
  }
  return preview;
}

export async function guardarLineasConteo(sesionId: string, lineas: readonly LineaConteoEntrada[], actor: string) {
  await sesionAbierta(sesionId);
  const guardadas = [];
  for (const linea of lineas) {
    const productoId = await resolverProductoId(linea.productoId);
    for (const ubicacion of ["anaquel", "deposito"] as const) {
      const escrita = await agregarLineaConteo(
        sesionId,
        { productoId, ubicacion, cantidad: linea[ubicacion] },
        actor
      );
      guardadas.push(escrita);
    }
  }
  return guardadas;
}

export async function reconciliarExistencia(productoId: string): Promise<number> {
  const suma = existenciaDeMovimientos((await cantidadesDe(productoId)).map((item) => item.cantidad));
  await escribirExistencia(productoId, suma, false);
  return suma;
}

function mapSesion(row: Record<string, unknown>) {
  return {
    id: String(row.id),
    estado: String(row.estado),
    abiertoPor: text(row.abierto_por),
    abiertoEn: text(row.abierto_en),
    contadoEn: text(row.contado_en) ?? text(row.abierto_en),
    cerradoPor: text(row.cerrado_por),
    cerradoEn: text(row.cerrado_en),
    notas: text(row.notas),
  };
}

export async function listarConteos(estado: string | null) {
  const filtro = estado ? estado.trim().toLowerCase() : "";
  if (filtro && filtro !== "abierta" && filtro !== "cerrada") {
    throw new FichaError("El estado tiene que ser abierta o cerrada");
  }
  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("inventario_sesiones")
    .select("id, estado, abierto_por, abierto_en, contado_en, cerrado_por, cerrado_en, notas")
    .order("abierto_en", { ascending: false })
    .limit(50);
  if (filtro) {
    query = query.eq("estado", filtro);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => mapSesion(row as Record<string, unknown>));
}

export async function leerConteo(sesionId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("inventario_sesiones")
    .select("id, estado, abierto_por, abierto_en, contado_en, cerrado_por, cerrado_en, notas")
    .eq("id", sesionId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese conteo", 404);
  }
  const preview = await previsualizarConteo(sesionId);
  const lineas = await listarLineasConteo(sesionId);
  return { conteo: mapSesion(data as Record<string, unknown>), preview, lineas };
}

async function listarLineasConteo(sesionId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("inventario_sesion_lineas")
    .select("id, producto_id, ubicacion, cantidad, foto_id, contado_por")
    .eq("sesion_id", sesionId)
    .order("id");
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    productoId: String(row.producto_id),
    ubicacion: String(row.ubicacion),
    cantidad: num(row.cantidad),
    fotoId: text(row.foto_id),
    contadoPor: text(row.contado_por),
  }));
}

export async function borrarFotoLineaConteo(sesionId: string, lineaId: string) {
  if (!isUuid(sesionId) || !isUuid(lineaId)) {
    throw new FichaError("No encontramos esa línea", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("inventario_sesion_lineas")
    .select("id, producto_id, foto_id")
    .eq("id", lineaId)
    .eq("sesion_id", sesionId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos esa línea", 404);
  }
  const fotoId = typeof data.foto_id === "string" && data.foto_id ? data.foto_id : "";
  if (!fotoId) {
    throw new FichaError("Esa línea no tiene foto", 404);
  }
  const { error: clearError } = await supabase.from("inventario_sesion_lineas").update({ foto_id: null }).eq("id", lineaId);
  if (clearError) {
    throw clearError;
  }
  const { data: otras, error: otrasError } = await supabase.from("inventario_sesion_lineas").select("id").eq("foto_id", fotoId).limit(1);
  if (otrasError) {
    throw otrasError;
  }
  if (!otras?.length) {
    await borrarFotoProducto(String(data.producto_id), fotoId);
  }
  return { borrada: true, lineaId, fotoId };
}

export async function previsualizarConteo(sesionId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("inventario_sesiones").select("id, contado_en, abierto_en").eq("id", sesionId).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese conteo", 404);
  }
  const contadoEn = text(data.contado_en) ?? text(data.abierto_en) ?? new Date().toISOString();
  return evaluarConteo(sesionId, contadoEn);
}

export async function cerrarConteoSesion(sesionId: string, actor: string) {
  const supabase = getSupabaseAdminClient();
  const { data: sesion, error: sesionError } = await supabase.from("inventario_sesiones").select("id, estado, contado_en, abierto_en").eq("id", sesionId).maybeSingle();
  if (sesionError) {
    throw sesionError;
  }
  if (!sesion) {
    throw new FichaError("No encontramos ese conteo", 404);
  }
  if (sesion.estado === "cerrada") {
    return { id: sesionId, estado: "cerrada", repetido: true, ajustes: [] as PreviewLinea[], pendientes: [] as PreviewLinea[] };
  }
  const contadoEn = text(sesion.contado_en) ?? text(sesion.abierto_en) ?? new Date().toISOString();
  const preview = await evaluarConteo(sesionId, contadoEn);
  const ajustes = [];
  const pendientes = [];
  const fecha = todayDayKey();
  for (const linea of preview) {
    if (!linea.aplica || linea.contada == null || linea.diferencia == null) {
      pendientes.push(linea);
      continue;
    }
    const aplicado = await aplicarMovimiento({
      productoId: linea.productoId,
      tipo: "conteo",
      delta: linea.diferencia,
      fijada: linea.contada,
      idempotencia: `conteo:${sesionId}:${linea.productoId}`,
      grupo: `conteo:${sesionId}`,
      refTipo: "conteo",
      refId: sesionId,
      actor,
      notas: `diferencia ${linea.diferencia}`,
      ocurridoEn: contadoEn,
    });
    const conteo = await supabase.from("inventario_conteos").upsert(
      { tienda: TIENDA, fecha, product_id: linea.productoId, cantidad: linea.contada, origen: "conteo" },
      { onConflict: "tienda,fecha,product_id" }
    );
    if (conteo.error && !esEsquemaPendiente(conteo.error)) {
      throw conteo.error;
    }
    ajustes.push({ ...linea, estado: aplicado.estado });
    await registrarHecho({
      sujetoTipo: "producto",
      sujetoId: linea.productoId,
      tipo: "conteo",
      texto: fraseConteo(linea.contada, linea.diferencia),
      fuenteTabla: "inventario_sesiones",
      fuenteId: sesionId,
      actor,
      ocurridoEn: contadoEn,
      idempotencia: `conteo:${sesionId}:${linea.productoId}`,
    });
  }
  const { error } = await supabase
    .from("inventario_sesiones")
    .update({ estado: "cerrada", cerrado_por: actor, cerrado_en: new Date().toISOString() })
    .eq("id", sesionId);
  if (error) {
    throw error;
  }
  await publishAgentEvent("conteo.cerrado", { id: sesionId, ajustes: ajustes.length, pendientes: pendientes.length });
  return { id: sesionId, estado: "cerrada", repetido: false, ajustes, pendientes };
}

function paginaInventario(filtro: { cursor?: string | null; limit?: string | number | null }, defaultLimit: number) {
  const offset = Math.max(0, Number.parseInt(String(filtro.cursor ?? "0"), 10) || 0);
  const parsed = typeof filtro.limit === "number" ? filtro.limit : Number.parseInt(String(filtro.limit ?? ""), 10);
  const limit = Number.isFinite(parsed) && parsed > 0 ? Math.min(Math.trunc(parsed), defaultLimit) : defaultLimit;
  return { offset, limit };
}

export async function listarMovimientos(filtro: {
  productoId?: string;
  desde?: string;
  hasta?: string;
  tipo?: string;
  cursor?: string | null;
  limit?: string | number | null;
}) {
  const { offset, limit } = paginaInventario(filtro, MOVIMIENTOS_PAGE);
  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("existencias_movimientos")
    .select("id, producto_id, tipo, cantidad, cantidad_fijada, existencia_despues, ref_tipo, ref_id, actor, notas, creado_en, ocurrido_en, products(nombre)")
    .order("ocurrido_en", { ascending: false })
    .order("id", { ascending: false })
    .range(offset, offset + limit);
  if (filtro.productoId) {
    const productoId = await resolverProductoId(filtro.productoId);
    query = query.eq("producto_id", productoId);
  }
  if (filtro.tipo) {
    const tipo = filtro.tipo === "consumoInterno" ? "consumo_interno" : filtro.tipo;
    query = query.eq("tipo", tipo);
  }
  if (filtro.desde) {
    query = query.gte("ocurrido_en", `${filtro.desde}T00:00:00.000Z`);
  }
  if (filtro.hasta) {
    query = query.lte("ocurrido_en", `${filtro.hasta}T23:59:59.999Z`);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  const rows = (data ?? []).map((row) => mapMovimiento(row as Record<string, unknown>));
  const hasMore = rows.length > limit;
  const movimientos = hasMore ? rows.slice(0, limit) : rows;
  return {
    movimientos,
    nextCursor: hasMore ? String(offset + limit) : null,
  };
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
    ocurridoEn: text(row.ocurrido_en) ?? text(row.creado_en),
  };
}

export async function listarExistencias(filtro: {
  q?: string;
  proveedorId?: string;
  bajoMinimo?: boolean;
  cursor?: string | null;
  limit?: string | number | null;
}) {
  const { offset, limit } = paginaInventario(filtro, EXISTENCIAS_PAGE);
  const supabase = getSupabaseAdminClient();
  let idsProveedor: string[] | null = null;
  if (filtro.proveedorId) {
    const { data, error } = await supabase.from("producto_proveedor").select("producto_id").eq("proveedor_id", filtro.proveedorId).eq("activo", true).limit(1000);
    if (error) {
      throw error;
    }
    idsProveedor = (data ?? []).map((row) => String(row.producto_id));
    if (!idsProveedor.length) {
      return { existencias: [], nextCursor: null as string | null };
    }
  }
  let query = supabase
    .from("products")
    .select("id, nombre, codigo_odoo, codigo_barras, existencia, existencia_contada_en, minimo, maximo, punto_reorden")
    .not("existencia", "is", null)
    .order("nombre")
    .order("id")
    .range(offset, offset + limit);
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
  const filas = (data ?? []).map((row) => ({
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    codigoOdoo: text(row.codigo_odoo),
    existencia: num(row.existencia),
    contadoEn: text(row.existencia_contada_en),
    minimo: num(row.minimo),
    maximo: num(row.maximo),
    puntoReorden: num(row.punto_reorden),
  }));
  const hasMore = filas.length > limit;
  const pagina = hasMore ? filas.slice(0, limit) : filas;
  const productos = pagina.filter((item) => !filtro.bajoMinimo || (item.minimo != null && item.existencia != null && item.existencia < item.minimo));
  if (!productos.length) {
    return { existencias: [], nextCursor: hasMore ? String(offset + limit) : null };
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
  return {
    existencias: productos.map((producto) => {
      const desde = producto.contadoEn;
      const suyos = (movimientos ?? [])
        .filter((row) => String(row.producto_id) === producto.id && (!desde || String(row.creado_en) >= desde))
        .slice(0, 50)
        .map((row) => mapMovimiento(row as Record<string, unknown>));
      return { ...producto, movimientos: suyos };
    }),
    nextCursor: hasMore ? String(offset + limit) : null,
  };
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

function unidadesDeFilas(filas: Array<{ unidades?: unknown; es_presentacion_compra?: unknown }>): number | null {
  const compra = filas.find((row) => row.es_presentacion_compra === true) ?? filas[0];
  const unidades = num(compra?.unidades);
  return unidades != null && unidades > 0 ? unidades : null;
}

async function unidadesParaStock(productoId: string, proveedorId: string | null): Promise<number | null> {
  if (proveedorId) {
    const propia = await unidadesPresentacionCompra(productoId, proveedorId);
    if (propia && propia.unidades > 0) {
      return propia.unidades;
    }
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_presentaciones")
    .select("unidades, es_presentacion_compra, proveedor_id")
    .eq("producto_id", productoId)
    .limit(20);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return null;
    }
    throw error;
  }
  const filas = data ?? [];
  const delProveedor = proveedorId ? filas.filter((row) => text(row.proveedor_id) === proveedorId) : [];
  const generales = filas.filter((row) => row.proveedor_id == null);
  return unidadesDeFilas(delProveedor) ?? unidadesDeFilas(generales);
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
    cantidadComprada: number | null;
    unidadesTotales: number | null;
    unidadesPorPresentacion: number | null;
    costoUnitario: number | null;
    recepcionEn?: string | null;
  }>;
}): Promise<void> {
  try {
    const activas = new Set<string>();
    for (const linea of input.lineas) {
      if (linea.recepcion === "pendiente") {
        continue;
      }
      const delCatalogo = linea.productoId ? await unidadesParaStock(linea.productoId, input.proveedorId) : null;
      const unidadesPresentacion =
        linea.unidadesPorPresentacion != null && linea.unidadesPorPresentacion > 0 ? linea.unidadesPorPresentacion : delCatalogo;
      const decision = unidadesDeRecepcion({
        productoId: linea.productoId,
        cantidadComprada: linea.cantidadComprada,
        unidadesTotales: linea.unidadesTotales,
        cantidadRecibida: linea.cantidadRecibida,
        unidadesPresentacion,
      });
      if (!decision.mueve || !linea.productoId) {
        continue;
      }
      activas.add(linea.id);
      await aplicarMovimiento({
        productoId: linea.productoId,
        tipo: "recepcion",
        delta: decision.unidades,
        fijada: null,
        idempotencia: `recepcion:${linea.id}`,
        grupo: `factura:${input.facturaId}`,
        refTipo: "factura",
        refId: input.facturaId,
        actor: input.actor,
        notas: linea.recepcion,
        ocurridoEn: linea.recepcionEn ?? input.cuando,
      });
      await registrarHecho({
        sujetoTipo: "producto",
        sujetoId: linea.productoId,
        tipo: "recepcion",
        texto: fraseRecepcion(decision.unidades),
        proveedorId: input.proveedorId,
        fuenteTabla: "factura_lineas",
        fuenteId: linea.id,
        actor: input.actor,
        ocurridoEn: linea.recepcionEn ?? input.cuando,
        idempotencia: `recepcion:${linea.id}`,
      });
      if (input.proveedorId && decision.unidades > 0 && linea.recepcion !== "regalo") {
        await actualizarCostoRecepcion(linea.productoId, input.proveedorId, linea.costoUnitario, input.cuando);
      }
    }
    const supabase = getSupabaseAdminClient();
    const previos = await supabase.from("existencias_movimientos").select("id, producto_id, idempotencia, cantidad").eq("grupo", `factura:${input.facturaId}`);
    if (previos.error) {
      if (esEsquemaPendiente(previos.error)) {
        return;
      }
      throw previos.error;
    }
    for (const row of previos.data ?? []) {
      const idempotencia = text(row.idempotencia) ?? "";
      const lineaId = idempotencia.startsWith("recepcion:") ? idempotencia.slice("recepcion:".length) : "";
      if (!lineaId || activas.has(lineaId) || (num(row.cantidad) ?? 0) === 0) {
        continue;
      }
      await aplicarMovimiento({
        productoId: String(row.producto_id),
        tipo: "recepcion",
        delta: 0,
        fijada: null,
        idempotencia,
        grupo: `factura:${input.facturaId}`,
        refTipo: "factura",
        refId: input.facturaId,
        actor: input.actor,
        notas: "revertida",
        ocurridoEn: input.cuando,
      });
    }
    if (activas.size) {
      await publishAgentEvent("recepcion.confirmada", { facturaId: input.facturaId, lineas: activas.size });
    }
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
}

export async function sincronizarStockFactura(facturaId: string, actor: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const header = await supabase.from("facturas").select("id, proveedor_id").eq("id", facturaId).maybeSingle();
  if (header.error) {
    throw header.error;
  }
  if (!header.data) {
    throw new FichaError("No encontramos esa factura", 404);
  }
  const lineas = await supabase
    .from("factura_lineas")
    .select("id, producto_id, recepcion, recepcion_en, cantidad_recibida, cantidad_comprada, unidades_totales, unidades_por_presentacion, costo_unitario")
    .eq("factura_id", facturaId);
  if (lineas.error) {
    throw lineas.error;
  }
  const cuando = new Date().toISOString();
  await aplicarRecepcionFactura({
    facturaId,
    proveedorId: text(header.data.proveedor_id),
    cuando,
    actor,
    lineas: (lineas.data ?? []).map((linea) => ({
      id: String(linea.id),
      productoId: text(linea.producto_id),
      recepcion: text(linea.recepcion) ?? "pendiente",
      cantidadRecibida: num(linea.cantidad_recibida),
      cantidadComprada: num(linea.cantidad_comprada),
      unidadesTotales: num(linea.unidades_totales),
      unidadesPorPresentacion: num(linea.unidades_por_presentacion),
      costoUnitario: num(linea.costo_unitario),
      recepcionEn: text(linea.recepcion_en),
    })),
  });
}

export async function listarPendientesRecepcion() {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("factura_lineas")
    .select("id, factura_id, numero_linea, descripcion_original, producto_id, recepcion, cantidad_comprada, cantidad_recibida, unidades_totales, unidades_por_presentacion, facturas(proveedor_id, clave)")
    .in("recepcion", ["completa", "faltante", "regalo"])
    .order("numero_linea")
    .limit(400);
  if (error) {
    throw error;
  }
  const pendientes = [];
  for (const row of data ?? []) {
    const factura = Array.isArray(row.facturas) ? row.facturas[0] : row.facturas;
    const proveedorId = factura && typeof factura === "object" && "proveedor_id" in factura ? text((factura as { proveedor_id?: unknown }).proveedor_id) : null;
    const productoId = text(row.producto_id);
    const deLinea = num(row.unidades_por_presentacion);
    const unidades = deLinea != null && deLinea > 0 ? deLinea : productoId ? await unidadesParaStock(productoId, proveedorId) : null;
    const decision = unidadesDeRecepcion({
      productoId,
      cantidadComprada: num(row.cantidad_comprada),
      unidadesTotales: num(row.unidades_totales),
      cantidadRecibida: num(row.cantidad_recibida),
      unidadesPresentacion: unidades,
    });
    if (decision.mueve) {
      continue;
    }
    pendientes.push({
      lineaId: String(row.id),
      facturaId: String(row.factura_id),
      referencia: factura && typeof factura === "object" && "clave" in factura ? text((factura as { clave?: unknown }).clave) : null,
      numeroLinea: num(row.numero_linea),
      descripcion: text(row.descripcion_original),
      productoId,
      recepcion: text(row.recepcion),
      motivo: decision.motivo,
    });
  }
  return pendientes;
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
  const ordenes = await supabase.from("pos_ordenes").select("id, fecha").eq("sesion_id", sesion.data.id);
  if (ordenes.error) {
    throw ordenes.error;
  }
  const fechaPorOrden = new Map((ordenes.data ?? []).map((row) => [String(row.id), text(row.fecha)]));
  const ordenIds = (ordenes.data ?? []).map((row) => row.id);
  if (!ordenIds.length) {
    return { aplicadas: 0, iguales: 0, sinMatch: 0 };
  }
  const lineas = await supabase.from("pos_orden_lineas").select("odoo_id, product_id, cantidad, es_devolucion, match_estado, tienda, orden_id").in("orden_id", ordenIds);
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
      ocurridoEn: fechaPorOrden.get(String(linea.orden_id)) ?? new Date().toISOString(),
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

export async function corregirMovimiento(id: string, body: Record<string, unknown>, actor: string) {
  const movimientoId = id.trim();
  if (!movimientoId) {
    throw new FichaError("No encontramos ese movimiento", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("existencias_movimientos")
    .select("id, producto_id, tipo, cantidad, cantidad_fijada, idempotencia, grupo, ref_tipo, ref_id, ocurrido_en, notas")
    .eq("id", movimientoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese movimiento", 404);
  }
  const productoId = String(data.producto_id);
  const tipo = String(data.tipo) as TipoMovimiento;
  const anular = body.anulado === true;
  if (anular) {
    const { error: updateError } = await supabase
      .from("existencias_movimientos")
      .update({ cantidad: 0, cantidad_fijada: null, notas: text(body.motivo) ?? `anulado por ${actor}` })
      .eq("id", movimientoId);
    if (updateError) {
      throw updateError;
    }
    const existencia = await reajustarConteosPosteriores(productoId, null);
    await registrarCambios("inventario", productoId, actor, { cantidad: num(data.cantidad), anulado: false }, { cantidad: 0, anulado: true });
    return { id: movimientoId, anulado: true, existencia };
  }
  const cantidad = num(body.cantidad);
  if (cantidad == null) {
    throw new FichaError("Manda anulado true o cantidad");
  }
  const fijo = tipo === "ajuste" || tipo === "conteo";
  return aplicarMovimiento({
    productoId,
    tipo,
    delta: fijo ? 0 : cantidad,
    fijada: fijo ? cantidad : null,
    idempotencia: String(data.idempotencia ?? movimientoId),
    grupo: text(data.grupo),
    refTipo: String(data.ref_tipo ?? tipo),
    refId: String(data.ref_id ?? movimientoId),
    actor,
    notas: text(body.notas) ?? text(data.notas),
    ocurridoEn: text(data.ocurrido_en),
  });
}

export async function reabrirConteoSesion(sesionId: string, actor: string) {
  const supabase = getSupabaseAdminClient();
  const { data: sesion, error } = await supabase.from("inventario_sesiones").select("id, estado").eq("id", sesionId).maybeSingle();
  if (error) {
    throw error;
  }
  if (!sesion) {
    throw new FichaError("No encontramos ese conteo", 404);
  }
  if (sesion.estado !== "cerrada") {
    throw new FichaError("Ese conteo no está cerrado");
  }
  const movimientos = await supabase.from("existencias_movimientos").select("id, producto_id").eq("grupo", `conteo:${sesionId}`);
  if (movimientos.error) {
    throw movimientos.error;
  }
  const productos = new Set<string>();
  for (const row of movimientos.data ?? []) {
    productos.add(String(row.producto_id));
    const { error: borrar } = await supabase.from("existencias_movimientos").delete().eq("id", row.id);
    if (borrar) {
      throw borrar;
    }
  }
  for (const productoId of Array.from(productos)) {
    await reajustarConteosPosteriores(productoId, null);
  }
  const { error: abrir } = await supabase
    .from("inventario_sesiones")
    .update({ estado: "abierta", cerrado_por: null, cerrado_en: null })
    .eq("id", sesionId);
  if (abrir) {
    throw abrir;
  }
  await registrarCambios("inventario", sesionId, actor, { estado: "cerrada" }, { estado: "abierta" });
  return { id: sesionId, estado: "abierta", revertidos: (movimientos.data ?? []).length };
}

export async function actualizarNivelesBloque(
  items: unknown,
  actor: string
): Promise<Array<{ id: string; minimo: number | null; maximo: number | null }>> {
  if (!Array.isArray(items) || !items.length) {
    throw new FichaError("Manda items con productoId o codigoOdoo, minimo y maximo");
  }
  const resultados = [];
  for (const raw of items) {
    if (!raw || typeof raw !== "object") {
      throw new FichaError("Cada ítem tiene que ser un objeto");
    }
    const item = raw as Record<string, unknown>;
    const clave = text(item.productoId) ?? text(item.codigoOdoo) ?? text(item.codigo);
    if (!clave) {
      throw new FichaError("Cada ítem necesita productoId o codigoOdoo");
    }
    const patch: Record<string, unknown> = {};
    if ("minimo" in item) {
      patch.minimo = item.minimo;
    }
    if ("maximo" in item) {
      patch.maximo = item.maximo;
    }
    if (!Object.keys(patch).length) {
      throw new FichaError("Cada ítem tiene que traer minimo o maximo");
    }
    const producto = await actualizarFichaProducto(clave, patch, actor);
    resultados.push({ id: producto.id, minimo: producto.minimo ?? null, maximo: producto.maximo ?? null });
  }
  return resultados;
}
