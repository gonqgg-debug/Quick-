import { FichaError, puedeAprobarPedido, restarDias, sugerirCantidad, unidadesDePedido, type EstadoPedido } from "@/lib/fichas-shared";
import { isUuid } from "@/lib/facturas-shared";
import { todayDayKey } from "@/lib/local-day";
import { getSupabaseAdminClient } from "@/lib/supabase";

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

type LineaSugerida = {
  productoId: string;
  productoNombre: string | null;
  existencia: number | null;
  maximo: number | null;
  unidadesPorCaja: number | null;
  presentacion: string | null;
  cajas: number | null;
  unidades: number | null;
  ultimoCosto: number | null;
  velocidadDiaria: number;
  motivo: string | null;
};

export async function pedidoSugerido(proveedorId: string, fecha: string): Promise<LineaSugerida[]> {
  if (!isUuid(proveedorId)) {
    throw new FichaError("Manda proveedorId");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) {
    throw new FichaError("La fecha tiene que ser YYYY-MM-DD");
  }
  const supabase = getSupabaseAdminClient();
  const { data: relaciones, error } = await supabase
    .from("producto_proveedor")
    .select("producto_id, presentacion_compra_id, ultimo_costo, products(nombre, existencia, maximo, multiplo_pedido)")
    .eq("proveedor_id", proveedorId)
    .eq("activo", true)
    .limit(1000);
  if (error) {
    throw error;
  }
  const filas = relaciones ?? [];
  const presentacionIds = filas.map((row) => text(row.presentacion_compra_id)).filter((id): id is string => Boolean(id));
  const presentaciones = new Map<string, { unidades: number; presentacion: string }>();
  if (presentacionIds.length) {
    const { data, error: presentacionError } = await supabase.from("producto_presentaciones").select("id, unidades, presentacion").in("id", presentacionIds);
    if (presentacionError) {
      throw presentacionError;
    }
    for (const row of data ?? []) {
      const unidades = num(row.unidades);
      if (unidades != null && unidades > 0) {
        presentaciones.set(String(row.id), { unidades, presentacion: String(row.presentacion) });
      }
    }
  }
  const productoIds = filas.map((row) => String(row.producto_id));
  const ventas = await ventas28(productoIds, fecha);
  return filas.map((row) => {
    const producto = Array.isArray(row.products) ? row.products[0] : row.products;
    const record = (producto ?? {}) as { nombre?: unknown; existencia?: unknown; maximo?: unknown; multiplo_pedido?: unknown };
    const presentacion = presentaciones.get(text(row.presentacion_compra_id) ?? "");
    const sugerido = sugerirCantidad({
      maximo: num(record.maximo),
      existencia: num(record.existencia),
      unidadesPorCaja: unidadesDePedido(num(record.multiplo_pedido), presentacion?.unidades ?? null),
      ultimoCosto: num(row.ultimo_costo),
      unidadesVendidas28: ventas.get(String(row.producto_id)) ?? 0,
    });
    return {
      productoId: String(row.producto_id),
      productoNombre: text(record.nombre),
      existencia: num(record.existencia),
      maximo: num(record.maximo),
      unidadesPorCaja: presentacion?.unidades ?? null,
      presentacion: presentacion?.presentacion ?? null,
      ...sugerido,
    };
  });
}

function sumarVentas(filas: Array<{ product_id?: unknown; cantidad?: unknown; unidades?: unknown; es_devolucion?: unknown }>, totales: Map<string, number>, campo: "cantidad" | "unidades") {
  for (const row of filas) {
    if (row.es_devolucion === true || !row.product_id) {
      continue;
    }
    const id = String(row.product_id);
    totales.set(id, (totales.get(id) ?? 0) + Math.abs(num(campo === "unidades" ? row.unidades : row.cantidad) ?? 0));
  }
}

/** Unidades vendidas en 28 días hasta `fecha`. Usa el resumen diario; si falta, las líneas del POS. */
export async function ventas28(productoIds: string[], fecha: string): Promise<Map<string, number>> {
  const totales = new Map<string, number>();
  if (!productoIds.length) {
    return totales;
  }
  const supabase = getSupabaseAdminClient();
  const desde = restarDias(fecha, 27);
  const resumen = await supabase
    .from("resumen_producto_dia")
    .select("product_id, unidades")
    .in("product_id", productoIds)
    .gte("fecha", desde)
    .lte("fecha", fecha);
  if (!resumen.error) {
    sumarVentas(resumen.data ?? [], totales, "unidades");
    return totales;
  }
  const { data, error } = await supabase
    .from("pos_orden_lineas")
    .select("product_id, cantidad, es_devolucion, match_estado, pos_ordenes!inner(fecha_operativa)")
    .in("product_id", productoIds)
    .eq("match_estado", "match")
    .gte("pos_ordenes.fecha_operativa", desde)
    .lte("pos_ordenes.fecha_operativa", fecha);
  if (error) {
    return totales;
  }
  sumarVentas(data ?? [], totales, "cantidad");
  return totales;
}

type LineaPedido = {
  productoId: string;
  productoNombre: string | null;
  cajas: number | null;
  unidades: number;
  ultimoCosto: number | null;
  velocidadDiaria: number | null;
};

type Pedido = {
  id: string;
  proveedorId: string;
  proveedorNombre: string | null;
  fecha: string;
  estado: EstadoPedido;
  creadoPor: string;
  aprobadoPor: string | null;
  aprobadoEn: string | null;
  notas: string | null;
  lineas: LineaPedido[];
};

function mapPedido(row: Record<string, unknown>, lineas: LineaPedido[]): Pedido {
  const proveedor = Array.isArray(row.proveedores) ? row.proveedores[0] : row.proveedores;
  return {
    id: String(row.id),
    proveedorId: String(row.proveedor_id),
    proveedorNombre: proveedor && typeof proveedor === "object" && "nombre" in proveedor ? text((proveedor as { nombre?: unknown }).nombre) : null,
    fecha: String(row.fecha).slice(0, 10),
    estado: String(row.estado) as EstadoPedido,
    creadoPor: String(row.creado_por),
    aprobadoPor: text(row.aprobado_por),
    aprobadoEn: text(row.aprobado_en),
    notas: text(row.notas),
    lineas,
  };
}

async function lineasDe(pedidoId: string): Promise<LineaPedido[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("pedido_compra_lineas")
    .select("producto_id, cajas, unidades, ultimo_costo, velocidad_diaria, products(nombre)")
    .eq("pedido_id", pedidoId);
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => {
    const producto = Array.isArray(row.products) ? row.products[0] : row.products;
    return {
      productoId: String(row.producto_id),
      productoNombre: producto && typeof producto === "object" ? text((producto as { nombre?: unknown }).nombre) : null,
      cajas: num(row.cajas),
      unidades: num(row.unidades) ?? 0,
      ultimoCosto: num(row.ultimo_costo),
      velocidadDiaria: num(row.velocidad_diaria),
    };
  });
}

export async function listarPedidos(filtro: { proveedorId?: string; estado?: string }): Promise<Pedido[]> {
  const supabase = getSupabaseAdminClient();
  let query = supabase.from("pedidos_compra").select("id, proveedor_id, fecha, estado, creado_por, aprobado_por, aprobado_en, notas, proveedores(nombre)").order("fecha", { ascending: false }).limit(100);
  if (filtro.proveedorId && isUuid(filtro.proveedorId)) {
    query = query.eq("proveedor_id", filtro.proveedorId);
  }
  if (filtro.estado) {
    query = query.eq("estado", filtro.estado);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  const pedidos = [];
  for (const row of data ?? []) {
    pedidos.push(mapPedido(row as Record<string, unknown>, await lineasDe(String(row.id))));
  }
  return pedidos;
}

export async function leerPedido(id: string): Promise<Pedido> {
  if (!isUuid(id)) {
    throw new FichaError("No encontramos ese pedido", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("pedidos_compra")
    .select("id, proveedor_id, fecha, estado, creado_por, aprobado_por, aprobado_en, notas, proveedores(nombre)")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese pedido", 404);
  }
  return mapPedido(data as Record<string, unknown>, await lineasDe(id));
}

export async function crearPedido(body: Record<string, unknown>, actor: string): Promise<Pedido> {
  if (body.estado === "aprobado") {
    if (!puedeAprobarPedido(actor)) {
      throw new FichaError("Un bot no puede aprobar un pedido. Lo aprueba una persona en el panel", 403);
    }
  }
  if (body.estado != null && body.estado !== "borrador") {
    throw new FichaError("Un pedido nuevo queda en borrador");
  }
  const proveedorId = typeof body.proveedorId === "string" ? body.proveedorId.trim() : "";
  if (!isUuid(proveedorId)) {
    throw new FichaError("Manda proveedorId");
  }
  const fecha = typeof body.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha) ? body.fecha : todayDayKey();
  let lineas = leerLineas(body.lineas);
  if (!lineas.length) {
    const sugerido = await pedidoSugerido(proveedorId, fecha);
    lineas = sugerido
      .filter((item) => (item.unidades ?? 0) > 0)
      .map((item) => ({
        productoId: item.productoId,
        cajas: item.cajas,
        unidades: item.unidades ?? 0,
        ultimoCosto: item.ultimoCosto,
        velocidadDiaria: item.velocidadDiaria,
      }));
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("pedidos_compra")
    .insert({ proveedor_id: proveedorId, fecha, estado: "borrador", creado_por: actor, notas: text(body.notas) })
    .select("id")
    .single();
  if (error || !data) {
    throw error ?? new FichaError("No pudimos guardar el pedido");
  }
  if (lineas.length) {
    const { error: lineasError } = await supabase.from("pedido_compra_lineas").insert(
      lineas.map((linea) => ({
        pedido_id: data.id,
        producto_id: linea.productoId,
        cajas: linea.cajas,
        unidades: linea.unidades,
        ultimo_costo: linea.ultimoCosto,
        velocidad_diaria: linea.velocidadDiaria,
      }))
    );
    if (lineasError) {
      throw lineasError;
    }
  }
  return leerPedido(String(data.id));
}

function leerLineas(value: unknown): Array<{ productoId: string; cajas: number | null; unidades: number; ultimoCosto: number | null; velocidadDiaria: number | null }> {
  if (value == null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new FichaError("lineas tiene que ser una lista");
  }
  return value.map((item) => {
    if (!item || typeof item !== "object") {
      throw new FichaError("Cada línea necesita productoId y unidades");
    }
    const record = item as Record<string, unknown>;
    const productoId = typeof record.productoId === "string" ? record.productoId.trim() : "";
    const unidades = num(record.unidades);
    if (!isUuid(productoId) || unidades == null || unidades < 0) {
      throw new FichaError("Cada línea necesita productoId y unidades");
    }
    return {
      productoId,
      cajas: num(record.cajas),
      unidades,
      ultimoCosto: num(record.ultimoCosto),
      velocidadDiaria: num(record.velocidadDiaria),
    };
  });
}

export async function actualizarPedido(id: string, body: Record<string, unknown>, actor: string): Promise<Pedido> {
  const pedido = await leerPedido(id);
  if (body.estado === "aprobado" || (typeof body.estado === "string" && body.estado.trim() === "aprobado")) {
    if (!puedeAprobarPedido(actor)) {
      throw new FichaError("Un bot no puede aprobar un pedido. Lo aprueba una persona en el panel", 403);
    }
  }
  const supabase = getSupabaseAdminClient();
  const payload: Record<string, unknown> = {};
  if ("notas" in body && pedido.estado === "borrador") {
    payload.notas = text(body.notas);
  }
  if ("estado" in body && typeof body.estado === "string") {
    const pedidoEstado = body.estado.trim() as EstadoPedido;
    if (pedidoEstado === "aprobado") {
      if (pedido.estado !== "borrador") {
        throw new FichaError("Solo se aprueba un pedido en borrador");
      }
      payload.estado = "aprobado";
      payload.aprobado_por = text(body.aprobadoPor) ?? actor;
      payload.aprobado_en = new Date().toISOString();
    } else if (pedidoEstado === "enviado") {
      if (pedido.estado !== "aprobado") {
        throw new FichaError("El pedido se envía después de que una persona lo apruebe");
      }
      payload.estado = "enviado";
    } else if (pedidoEstado === "recibido") {
      if (pedido.estado !== "enviado" && pedido.estado !== "aprobado") {
        throw new FichaError("El pedido se marca recibido después de aprobarlo");
      }
      payload.estado = "recibido";
    } else if (pedidoEstado !== pedido.estado) {
      throw new FichaError("Ese estado no es válido");
    }
  }
  if ("lineas" in body) {
    if (pedido.estado !== "borrador") {
      throw new FichaError("Las líneas solo se editan en borrador");
    }
    const lineas = leerLineas(body.lineas);
    const { error: borrarError } = await supabase.from("pedido_compra_lineas").delete().eq("pedido_id", id);
    if (borrarError) {
      throw borrarError;
    }
    if (lineas.length) {
      const { error: insertError } = await supabase.from("pedido_compra_lineas").insert(
        lineas.map((linea) => ({
          pedido_id: id,
          producto_id: linea.productoId,
          cajas: linea.cajas,
          unidades: linea.unidades,
          ultimo_costo: linea.ultimoCosto,
          velocidad_diaria: linea.velocidadDiaria,
        }))
      );
      if (insertError) {
        throw insertError;
      }
    }
  }
  if (Object.keys(payload).length) {
    const { error } = await supabase.from("pedidos_compra").update(payload).eq("id", id);
    if (error) {
      throw error;
    }
  }
  if (!Object.keys(payload).length && !("lineas" in body) && !("notas" in body)) {
    throw new FichaError("No hay cambios");
  }
  return leerPedido(id);
}

export async function aprobarPedido(id: string, aprobadoPor: string): Promise<Pedido> {
  if (!puedeAprobarPedido("persona")) {
    throw new FichaError("Un bot no puede aprobar un pedido", 403);
  }
  return actualizarPedido(id, { estado: "aprobado", aprobadoPor }, "persona");
}
