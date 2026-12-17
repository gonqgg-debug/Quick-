import type { CapturaMime } from "@/lib/compra-fiscal";
import { isUuid } from "@/lib/facturas-shared";
import {
  cuotaMensualEq,
  parseLegalEstatus,
  parseMoneda,
  parsePrestamoEstatus,
  parsePrestamoFrecuencia,
  proximoVencimientoDe,
  requireCategoriaEditable,
  vencimientoDe,
  type AlertaVencimiento,
  type LegalCategoria,
  type LegalDocumento,
  type Prestamo,
  type PrestamoPago,
  type PrestamosResumen,
} from "@/lib/legal-shared";
import { calendarDayKey, todayDayKey } from "@/lib/local-day";
import { toMoney } from "@/lib/money";
import { downloadRrhhLegalArchivo, removeRrhhLegalArchivo, storeRrhhLegalArchivo } from "@/lib/rrhh-legal-archivos";
import { optionalDay, optionalInt, parseAlerta, parseLegalCategoria } from "@/lib/legal-shared";
import { requireDay, requireMoney, requireText, requireUuid, RrhhError, textOrNull } from "@/lib/rrhh-shared";
import { listDocumentosLaborales } from "@/lib/rrhh";
import { getSupabaseAdminClient } from "@/lib/supabase";

function mapPago(row: Record<string, unknown>): PrestamoPago {
  return {
    id: String(row.id),
    prestamoId: String(row.prestamo_id),
    fecha: calendarDayKey(row.fecha),
    monto: toMoney(row.monto),
    capital: row.capital == null ? null : toMoney(row.capital),
    interes: row.interes == null ? null : toMoney(row.interes),
    nota: typeof row.nota === "string" && row.nota.trim() ? row.nota.trim() : null,
    filename: typeof row.filename === "string" ? row.filename : null,
    tieneArchivo: Boolean(row.storage_path),
    creadoEn: typeof row.creado_en === "string" ? row.creado_en : "",
  };
}

function mapPrestamo(row: Record<string, unknown>, pagos: PrestamoPago[]): Prestamo {
  const frecuencia = parsePrestamoFrecuencia(row.frecuencia) ?? "mensual";
  const estatus = parsePrestamoEstatus(row.estatus) ?? "vigente";
  const fechaInicio = calendarDayKey(row.fecha_inicio);
  const fechaVencimiento = calendarDayKey(row.fecha_vencimiento) || null;
  const diaPago = typeof row.dia_pago === "number" ? row.dia_pago : Number(row.dia_pago) || null;
  const cuota = row.cuota_periodica == null ? null : toMoney(row.cuota_periodica);
  return {
    id: String(row.id),
    acreedor: String(row.acreedor ?? ""),
    concepto: typeof row.concepto === "string" && row.concepto.trim() ? row.concepto.trim() : null,
    montoOriginal: toMoney(row.monto_original),
    moneda: parseMoneda(row.moneda) ?? "DOP",
    tasaInteres: row.tasa_interes == null ? null : toMoney(row.tasa_interes),
    cuotaPeriodica: cuota,
    frecuencia,
    diaPago: Number.isInteger(diaPago) ? diaPago : null,
    fechaInicio,
    fechaVencimiento,
    saldoPendiente: toMoney(row.saldo_pendiente),
    estatus,
    notas: typeof row.notas === "string" && row.notas.trim() ? row.notas.trim() : null,
    filename: typeof row.filename === "string" ? row.filename : null,
    tieneArchivo: Boolean(row.storage_path),
    proximoVencimiento: proximoVencimientoDe({ fechaInicio, fechaVencimiento, diaPago, frecuencia, estatus }),
    cuotaMensualEq: cuotaMensualEq(cuota, frecuencia),
    pagos,
    creadoEn: typeof row.creado_en === "string" ? row.creado_en : "",
  };
}

function mapLegalDoc(row: Record<string, unknown>): LegalDocumento {
  const fechaVencimiento = calendarDayKey(row.fecha_vencimiento) || null;
  const estatusRaw = parseLegalEstatus(row.estatus) ?? "vigente";
  const vencimiento = vencimientoDe(fechaVencimiento);
  const estatus = estatusRaw === "archivado" ? "archivado" : vencimiento.nivel === "vencido" ? "vencido" : estatusRaw;
  return {
    id: String(row.id),
    titulo: String(row.titulo ?? ""),
    categoria: row.categoria === "comercial_locales" ? "comercial_locales" : "corporativo_fiscal",
    numeroReferencia: typeof row.numero_referencia === "string" && row.numero_referencia.trim() ? row.numero_referencia.trim() : null,
    entidad: typeof row.entidad === "string" && row.entidad.trim() ? row.entidad.trim() : null,
    fechaEmision: calendarDayKey(row.fecha_emision) || null,
    fechaVencimiento,
    estatus,
    notas: typeof row.notas === "string" && row.notas.trim() ? row.notas.trim() : null,
    filename: typeof row.filename === "string" ? row.filename : null,
    mime: typeof row.mime === "string" ? row.mime : null,
    tieneArchivo: Boolean(row.storage_path),
    origen: "legal",
    empleadoId: null,
    empleadoNombre: null,
    vencimiento,
    creadoEn: typeof row.creado_en === "string" ? row.creado_en : "",
  };
}

function laboralComoLegal(): Promise<LegalDocumento[]> {
  return listDocumentosLaborales().then((docs) =>
    docs.map((doc) => ({
      id: doc.id,
      titulo: `${doc.tipo.replace(/_/g, " ")} — ${doc.empleadoNombre ?? "Empleado"}`,
      categoria: "laboral" as const,
      numeroReferencia: null,
      entidad: doc.empleadoNombre ?? null,
      fechaEmision: doc.fecha,
      fechaVencimiento: null,
      estatus: "vigente" as const,
      notas: doc.nota,
      filename: doc.filename,
      mime: doc.mime,
      tieneArchivo: doc.tieneArchivo,
      origen: "rrhh" as const,
      empleadoId: doc.empleadoId,
      empleadoNombre: doc.empleadoNombre ?? null,
      vencimiento: { nivel: "ok" as const, etiqueta: "En expediente RRHH", dias: null },
      creadoEn: doc.fecha,
    }))
  );
}

function pasaAlerta(doc: LegalDocumento, alerta: AlertaVencimiento | null): boolean {
  if (!alerta) {
    return true;
  }
  if (alerta === "vencidos") {
    return doc.vencimiento.nivel === "vencido";
  }
  const dias = Number(alerta);
  if (!Number.isFinite(dias) || doc.vencimiento.dias == null) {
    return false;
  }
  return doc.vencimiento.dias >= 0 && doc.vencimiento.dias <= dias;
}

export async function listLegalDocumentos(filtro: {
  categoria?: LegalCategoria | null;
  alerta?: AlertaVencimiento | null;
}): Promise<LegalDocumento[]> {
  const supabase = getSupabaseAdminClient();
  if (filtro.categoria === "laboral") {
    return (await laboralComoLegal()).filter((doc) => pasaAlerta(doc, filtro.alerta ?? null));
  }
  let query = supabase.from("legal_documentos").select("*").order("fecha_vencimiento", { ascending: true, nullsFirst: false });
  if (filtro.categoria) {
    query = query.eq("categoria", filtro.categoria);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  let docs = (data ?? []).map((row) => mapLegalDoc(row as Record<string, unknown>));
  if (!filtro.categoria) {
    docs = [...docs, ...(await laboralComoLegal())];
  }
  return docs.filter((doc) => pasaAlerta(doc, filtro.alerta ?? null));
}

function parseDocPayload(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const payload: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if (!partial || "titulo" in body) {
    payload.titulo = requireText(body.titulo, "El título");
  }
  if (!partial || "categoria" in body) {
    payload.categoria = requireCategoriaEditable(body.categoria);
  }
  if (!partial || "numeroReferencia" in body) {
    payload.numero_referencia = textOrNull(body.numeroReferencia, 80);
  }
  if (!partial || "entidad" in body) {
    payload.entidad = textOrNull(body.entidad, 180);
  }
  if (!partial || "fechaEmision" in body) {
    payload.fecha_emision = optionalDay(body.fechaEmision);
  }
  if (!partial || "fechaVencimiento" in body) {
    payload.fecha_vencimiento = optionalDay(body.fechaVencimiento);
  }
  if (!partial || "estatus" in body) {
    payload.estatus = parseLegalEstatus(body.estatus) ?? "vigente";
  }
  if (!partial || "notas" in body) {
    payload.notas = textOrNull(body.notas, 8000);
  }
  return payload;
}

export async function createLegalDocumento(
  body: Record<string, unknown>,
  archivo?: { bytes: Uint8Array; mime: CapturaMime; filename: string } | null
): Promise<LegalDocumento> {
  const payload = parseDocPayload(body, false);
  let path: string | null = null;
  if (archivo) {
    path = await storeRrhhLegalArchivo("legal", archivo.bytes, archivo.mime);
    payload.storage_path = path;
    payload.filename = archivo.filename;
    payload.mime = archivo.mime;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("legal_documentos").insert(payload).select("*").single();
  if (error) {
    await removeRrhhLegalArchivo(path);
    throw error;
  }
  return mapLegalDoc(data as Record<string, unknown>);
}

export async function updateLegalDocumento(
  id: string,
  body: Record<string, unknown>,
  archivo?: { bytes: Uint8Array; mime: CapturaMime; filename: string } | null
): Promise<LegalDocumento> {
  if (!isUuid(id)) {
    throw new RrhhError("El documento no existe", 404);
  }
  const payload = parseDocPayload(body, true);
  const supabase = getSupabaseAdminClient();
  const { data: current, error: readError } = await supabase.from("legal_documentos").select("storage_path").eq("id", id).maybeSingle();
  if (readError) {
    throw readError;
  }
  if (!current) {
    throw new RrhhError("El documento no existe", 404);
  }
  let path: string | null = null;
  if (archivo) {
    path = await storeRrhhLegalArchivo("legal", archivo.bytes, archivo.mime);
    payload.storage_path = path;
    payload.filename = archivo.filename;
    payload.mime = archivo.mime;
  }
  const { data, error } = await supabase.from("legal_documentos").update(payload).eq("id", id).select("*").maybeSingle();
  if (error || !data) {
    await removeRrhhLegalArchivo(path);
    throw error ?? new RrhhError("El documento no existe", 404);
  }
  if (path && typeof current.storage_path === "string") {
    await removeRrhhLegalArchivo(current.storage_path);
  }
  return mapLegalDoc(data as Record<string, unknown>);
}

export async function deleteLegalDocumento(id: string): Promise<void> {
  if (!isUuid(id)) {
    throw new RrhhError("El documento no existe", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("legal_documentos").select("storage_path").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new RrhhError("El documento no existe", 404);
  }
  const { error: delError } = await supabase.from("legal_documentos").delete().eq("id", id);
  if (delError) {
    throw delError;
  }
  await removeRrhhLegalArchivo(typeof data.storage_path === "string" ? data.storage_path : null);
}

export async function loadLegalDocumentoArchivo(id: string) {
  if (!isUuid(id)) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("legal_documentos").select("storage_path, filename").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  const path = typeof data?.storage_path === "string" ? data.storage_path : "";
  if (!path) {
    return null;
  }
  const file = await downloadRrhhLegalArchivo(path);
  if (!file) {
    return null;
  }
  return { ...file, filename: typeof data?.filename === "string" ? data.filename : "documento" };
}

function parsePrestamoPayload(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const payload: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if (!partial || "acreedor" in body) {
    payload.acreedor = requireText(body.acreedor, "El acreedor");
  }
  if (!partial || "concepto" in body) {
    payload.concepto = textOrNull(body.concepto, 240);
  }
  if (!partial || "montoOriginal" in body) {
    payload.monto_original = requireMoney(body.montoOriginal, "El monto original");
    if (!partial && body.saldoPendiente == null) {
      payload.saldo_pendiente = payload.monto_original;
    }
  }
  if (!partial || "saldoPendiente" in body) {
    payload.saldo_pendiente = requireMoney(body.saldoPendiente ?? body.montoOriginal, "El saldo pendiente");
  }
  if (!partial || "moneda" in body) {
    payload.moneda = parseMoneda(body.moneda) ?? "DOP";
  }
  if (!partial || "tasaInteres" in body) {
    payload.tasa_interes = body.tasaInteres == null || body.tasaInteres === "" ? null : requireMoney(body.tasaInteres, "La tasa");
  }
  if (!partial || "cuotaPeriodica" in body) {
    payload.cuota_periodica =
      body.cuotaPeriodica == null || body.cuotaPeriodica === "" ? null : requireMoney(body.cuotaPeriodica, "La cuota");
  }
  if (!partial || "frecuencia" in body) {
    payload.frecuencia = parsePrestamoFrecuencia(body.frecuencia) ?? "mensual";
  }
  if (!partial || "diaPago" in body) {
    payload.dia_pago = optionalInt(body.diaPago, 1, 31, "El día de pago");
  }
  if (!partial || "fechaInicio" in body) {
    payload.fecha_inicio = requireDay(body.fechaInicio, "La fecha de inicio");
  }
  if (!partial || "fechaVencimiento" in body) {
    payload.fecha_vencimiento = optionalDay(body.fechaVencimiento);
  }
  if (!partial || "estatus" in body) {
    payload.estatus = parsePrestamoEstatus(body.estatus) ?? "vigente";
  }
  if (!partial || "notas" in body) {
    payload.notas = textOrNull(body.notas, 8000);
  }
  return payload;
}

export async function listPrestamos(): Promise<{ prestamos: Prestamo[]; resumen: PrestamosResumen }> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("legal_prestamos").select("*").order("estatus").order("fecha_vencimiento");
  if (error) {
    throw error;
  }
  const { data: pagos, error: pagosError } = await supabase.from("legal_prestamo_pagos").select("*").order("fecha", { ascending: false });
  if (pagosError) {
    throw pagosError;
  }
  const pagosPor = new Map<string, PrestamoPago[]>();
  for (const row of pagos ?? []) {
    const pago = mapPago(row as Record<string, unknown>);
    const list = pagosPor.get(pago.prestamoId) ?? [];
    list.push(pago);
    pagosPor.set(pago.prestamoId, list);
  }
  const prestamos = (data ?? []).map((row) => mapPrestamo(row as Record<string, unknown>, pagosPor.get(String(row.id)) ?? []));
  const vigentes = prestamos.filter((item) => item.estatus === "vigente");
  const resumen: PrestamosResumen = {
    deudaVigenteDop: vigentes.filter((item) => item.moneda === "DOP").reduce((sum, item) => sum + item.saldoPendiente, 0),
    deudaVigenteUsd: vigentes.filter((item) => item.moneda === "USD").reduce((sum, item) => sum + item.saldoPendiente, 0),
    cuotasMensualesDop: vigentes.filter((item) => item.moneda === "DOP").reduce((sum, item) => sum + item.cuotaMensualEq, 0),
    cuotasMensualesUsd: vigentes.filter((item) => item.moneda === "USD").reduce((sum, item) => sum + item.cuotaMensualEq, 0),
    proximos: vigentes
      .filter((item) => item.proximoVencimiento)
      .sort((a, b) => (a.proximoVencimiento ?? "").localeCompare(b.proximoVencimiento ?? ""))
      .slice(0, 6)
      .map((item) => ({
        id: item.id,
        acreedor: item.acreedor,
        fecha: item.proximoVencimiento as string,
        cuota: item.cuotaPeriodica ?? 0,
        moneda: item.moneda,
      })),
  };
  return { prestamos, resumen };
}

export async function createPrestamo(
  body: Record<string, unknown>,
  archivo?: { bytes: Uint8Array; mime: CapturaMime; filename: string } | null
): Promise<Prestamo> {
  const payload = parsePrestamoPayload(body, false);
  let path: string | null = null;
  if (archivo) {
    path = await storeRrhhLegalArchivo("prestamos", archivo.bytes, archivo.mime);
    payload.storage_path = path;
    payload.filename = archivo.filename;
    payload.mime = archivo.mime;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("legal_prestamos").insert(payload).select("*").single();
  if (error) {
    await removeRrhhLegalArchivo(path);
    throw error;
  }
  return mapPrestamo(data as Record<string, unknown>, []);
}

export async function updatePrestamo(
  id: string,
  body: Record<string, unknown>,
  archivo?: { bytes: Uint8Array; mime: CapturaMime; filename: string } | null
): Promise<Prestamo> {
  if (!isUuid(id)) {
    throw new RrhhError("El préstamo no existe", 404);
  }
  const payload = parsePrestamoPayload(body, true);
  const supabase = getSupabaseAdminClient();
  const { data: current, error: readError } = await supabase.from("legal_prestamos").select("storage_path").eq("id", id).maybeSingle();
  if (readError) {
    throw readError;
  }
  if (!current) {
    throw new RrhhError("El préstamo no existe", 404);
  }
  let path: string | null = null;
  if (archivo) {
    path = await storeRrhhLegalArchivo("prestamos", archivo.bytes, archivo.mime);
    payload.storage_path = path;
    payload.filename = archivo.filename;
    payload.mime = archivo.mime;
  }
  const { error } = await supabase.from("legal_prestamos").update(payload).eq("id", id);
  if (error) {
    await removeRrhhLegalArchivo(path);
    throw error;
  }
  if (path && typeof current.storage_path === "string") {
    await removeRrhhLegalArchivo(current.storage_path);
  }
  const { prestamos } = await listPrestamos();
  const found = prestamos.find((item) => item.id === id);
  if (!found) {
    throw new RrhhError("El préstamo no existe", 404);
  }
  return found;
}

export async function registrarPago(
  prestamoId: string,
  body: Record<string, unknown>,
  archivo?: { bytes: Uint8Array; mime: CapturaMime; filename: string } | null
): Promise<Prestamo> {
  const id = requireUuid(prestamoId, "El préstamo");
  const { prestamos } = await listPrestamos();
  const prestamo = prestamos.find((item) => item.id === id);
  if (!prestamo) {
    throw new RrhhError("El préstamo no existe", 404);
  }
  const monto = requireMoney(body.monto, "El monto");
  if (!(monto > 0)) {
    throw new RrhhError("El pago tiene que ser mayor a cero");
  }
  const capital = body.capital == null || body.capital === "" ? null : requireMoney(body.capital, "El capital");
  const aplicado = capital != null && capital > 0 ? capital : monto;
  const nuevoSaldo = Math.round((prestamo.saldoPendiente - aplicado) * 100) / 100;
  if (nuevoSaldo < -0.009) {
    throw new RrhhError("El pago supera el saldo pendiente");
  }
  let path: string | null = null;
  if (archivo) {
    path = await storeRrhhLegalArchivo(`prestamos/${id}/pagos`, archivo.bytes, archivo.mime);
  }
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.from("legal_prestamo_pagos").insert({
    prestamo_id: id,
    fecha: requireDay(body.fecha ?? todayDayKey(), "La fecha del pago"),
    monto,
    capital,
    interes: body.interes == null || body.interes === "" ? null : requireMoney(body.interes, "El interés"),
    nota: textOrNull(body.nota, 500),
    storage_path: path,
    filename: archivo?.filename ?? null,
    mime: archivo?.mime ?? null,
  });
  if (error) {
    await removeRrhhLegalArchivo(path);
    throw error;
  }
  const saldo = Math.max(0, nuevoSaldo);
  const { error: updError } = await supabase
    .from("legal_prestamos")
    .update({
      saldo_pendiente: saldo,
      estatus: saldo <= 0 ? "saldado" : "vigente",
      actualizado_en: new Date().toISOString(),
    })
    .eq("id", id);
  if (updError) {
    throw updError;
  }
  const after = await listPrestamos();
  return after.prestamos.find((item) => item.id === id)!;
}

export async function loadPrestamoArchivo(id: string) {
  if (!isUuid(id)) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("legal_prestamos").select("storage_path, filename").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  const path = typeof data?.storage_path === "string" ? data.storage_path : "";
  if (!path) {
    return null;
  }
  const file = await downloadRrhhLegalArchivo(path);
  if (!file) {
    return null;
  }
  return { ...file, filename: typeof data?.filename === "string" ? data.filename : "contrato" };
}

export async function loadPagoArchivo(prestamoId: string, pagoId: string) {
  if (!isUuid(prestamoId) || !isUuid(pagoId)) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("legal_prestamo_pagos")
    .select("storage_path, filename")
    .eq("id", pagoId)
    .eq("prestamo_id", prestamoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  const path = typeof data?.storage_path === "string" ? data.storage_path : "";
  if (!path) {
    return null;
  }
  const file = await downloadRrhhLegalArchivo(path);
  if (!file) {
    return null;
  }
  return { ...file, filename: typeof data?.filename === "string" ? data.filename : "comprobante" };
}

export function parseLegalListQuery(params: URLSearchParams): {
  categoria: LegalCategoria | null;
  alerta: AlertaVencimiento | null;
} {
  return {
    categoria: parseLegalCategoria(params.get("categoria")),
    alerta: parseAlerta(params.get("alerta")),
  };
}

