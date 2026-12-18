import { publishAgentEvent } from "@/lib/agent-events";
import { parsePrice } from "@/lib/catalog-import";
import { calendarDayKey, isDayKey, yesterdayDayKey } from "@/lib/local-day";
import { toMoney } from "@/lib/money";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { getCajaParametros, getVarianzas } from "@/lib/caja";
import {
  defaultTurnoPeriodo,
  isCaja,
  isCajaLedgerTipo,
  isCajaMoneda,
  isCajaTurnoPeriodo,
  isCajaTurnoTipo,
  tipoTurnoDeFila,
  tipoTurnoDeNotas,
  type Caja,
  type CajaLedgerItem,
  type CajaLedgerTipo,
  type CajaMoneda,
  type CajaTurnoListItem,
  type CajaTurnoTipo,
} from "@/lib/admin-caja-shared";

const LIST_MAX = 500;
const TEXT_MAX = 500;
const TURNO_SELECT =
  "id, fecha, turno, tipo, sistema_tarjeta, sistema_efectivo, reportado_tarjeta, reportado_efectivo, reportado_usd, verificado, notas, cajero, anulado";
const TURNO_SELECT_BASE =
  "id, fecha, turno, sistema_tarjeta, sistema_efectivo, reportado_tarjeta, reportado_efectivo, reportado_usd, verificado, notas";
const LEDGER_SELECT = "id, fecha, caja, moneda, tipo, monto, concepto, referencia, compra_id, caja_contraparte";
const LEDGER_SELECT_BASE = "id, fecha, caja, moneda, tipo, monto, concepto, referencia";

type TurnoRow = Record<string, unknown>;
type LedgerRow = Record<string, unknown>;

function trimText(value: unknown, max: number): string {
  return typeof value === "string" ? value.trim().slice(0, max) : "";
}

function parseAmount(value: unknown, fallback = 0): number {
  if (typeof value === "number" && Number.isFinite(value) && value >= 0) {
    return toMoney(value);
  }
  if (typeof value === "string") {
    const parsed = parsePrice(value);
    if (parsed != null) {
      return parsed;
    }
    if (value.trim() === "") {
      return fallback;
    }
  }
  if (value == null || value === "") {
    return fallback;
  }
  throw new Error("El monto no es válido");
}

function mapTurno(row: TurnoRow): CajaTurnoListItem | null {
  const id = String(row.id ?? "");
  const fecha = calendarDayKey(row.fecha);
  const turno = row.turno;
  if (!id || !isDayKey(fecha) || !isCajaTurnoPeriodo(turno)) {
    return null;
  }
  const amounts = {
    reportadoEfectivo: toMoney(row.reportado_efectivo),
    reportadoUsd: toMoney(row.reportado_usd),
    tasaUsdDop: toMoney(row.tasa_usd_dop ?? row.tasaUsdDop),
    reportadoTarjeta: toMoney(row.reportado_tarjeta),
    sistemaTarjeta: toMoney(row.sistema_tarjeta),
    sistemaEfectivo: toMoney(row.sistema_efectivo),
    verificado: Boolean(row.verificado),
  };
  const varianzas = getVarianzas(amounts);
  const notas = trimText(row.notas, TEXT_MAX);
  const faltante = varianzas.varTotal < 0 ? toMoney(-varianzas.varTotal) : 0;
  const sobrante = varianzas.varTotal > 0 ? toMoney(varianzas.varTotal) : 0;
  return {
    id,
    fecha,
    turno,
    tipo: tipoTurnoDeFila(row),
    cajero: trimText(row.cajero, TEXT_MAX) || null,
    ...amounts,
    anulado: row.anulado === true,
    faltante,
    sobrante,
    notas: notas || null,
    ...varianzas,
  };
}

function mapLedger(row: LedgerRow): CajaLedgerItem | null {
  const id = String(row.id ?? "");
  const fecha = calendarDayKey(row.fecha);
  if (!id || !isDayKey(fecha) || !isCaja(row.caja) || !isCajaMoneda(row.moneda) || !isCajaLedgerTipo(row.tipo)) {
    return null;
  }
  const concepto = trimText(row.concepto, TEXT_MAX);
  const referencia = trimText(row.referencia, TEXT_MAX);
  return {
    id,
    fecha,
    caja: row.caja,
    moneda: row.moneda,
    tipo: row.tipo,
    monto: toMoney(row.monto),
    concepto: concepto || null,
    referencia: referencia || null,
    compraId: typeof row.compra_id === "string" && row.compra_id ? row.compra_id : null,
    cajaContraparte: typeof row.caja_contraparte === "string" && row.caja_contraparte ? row.caja_contraparte : null,
  };
}

export async function listCajaTurnos(fecha?: string | null): Promise<CajaTurnoListItem[]> {
  const supabase = getSupabaseAdminClient();
  const armar = (campos: string, conTipo: boolean) => {
    let query = supabase
      .from("caja_turnos")
      .select(campos)
      .order("fecha", { ascending: false })
      .order("turno", { ascending: false });
    if (conTipo) {
      query = query.order("tipo", { ascending: true });
    }
    query = query.limit(LIST_MAX);
    if (fecha && isDayKey(fecha)) {
      query = query.eq("fecha", fecha);
    }
    return query;
  };
  let { data, error } = await armar(TURNO_SELECT, true);
  if (error && columnaFalta(error)) {
    ({ data, error } = await armar(TURNO_SELECT_BASE, false));
  }
  if (error) {
    throw error;
  }
  const parametros = await getCajaParametros();
  return ((data ?? []) as unknown as TurnoRow[])
    .map((row) => mapTurno({ ...row, tasaUsdDop: parametros.tasaUsdDop }))
    .filter((row): row is CajaTurnoListItem => Boolean(row));
}

type CajaTurnoBody = {
  fecha?: unknown;
  turno?: unknown;
  tipo?: unknown;
  cajero?: unknown;
  sistemaTarjeta?: unknown;
  sistemaEfectivo?: unknown;
  reportadoTarjeta?: unknown;
  reportadoEfectivo?: unknown;
  reportadoUsd?: unknown;
  apertura?: unknown;
  cierre?: unknown;
  efectivo?: unknown;
  tarjeta?: unknown;
  usd?: unknown;
  verificado?: unknown;
  anulado?: unknown;
  notas?: unknown;
};

function hasOwn(body: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(body, key);
}

function hasAny(body: Record<string, unknown>, keys: string[]): boolean {
  return keys.some((key) => hasOwn(body, key));
}

export function leerTipoTurnoCaja(body: Record<string, unknown>, opciones?: { inferirDeNotas?: boolean }): CajaTurnoTipo {
  const raw = typeof body.tipo === "string" ? body.tipo.trim().toLowerCase() : "";
  if (isCajaTurnoTipo(raw)) {
    return raw;
  }
  if (raw) {
    throw new Error("El tipo tiene que ser pos o disashop");
  }
  if (opciones?.inferirDeNotas) {
    return tipoTurnoDeNotas(body.notas);
  }
  return "pos";
}

function columnaFalta(error: { message?: string } | null | undefined): boolean {
  return Boolean(error?.message && /schema cache|column|does not exist/i.test(error.message));
}

function sinColumnas(payload: Record<string, unknown>, columnas: string[]): Record<string, unknown> {
  const base = { ...payload };
  for (const columna of columnas) {
    delete base[columna];
  }
  return base;
}

function cajaTurnoPayload(body: CajaTurnoBody, opciones?: { hasta?: string }) {
  const fechaRaw = typeof body.fecha === "string" ? body.fecha.trim() : "";
  const hasta = opciones?.hasta ?? yesterdayDayKey();
  const fecha = isDayKey(fechaRaw) ? fechaRaw : hasta;
  if (!isDayKey(fecha) || fecha > hasta) {
    throw new Error("La fecha no es válida");
  }
  const turno = isCajaTurnoPeriodo(body.turno) ? body.turno : defaultTurnoPeriodo();
  return {
    fecha,
    turno,
    tipo: leerTipoTurnoCaja(body, { inferirDeNotas: true }),
    cajero: trimText(body.cajero, TEXT_MAX) || null,
    sistema_tarjeta: parseAmount(body.sistemaTarjeta, 0),
    sistema_efectivo: parseAmount(body.sistemaEfectivo ?? body.apertura, 0),
    reportado_tarjeta: parseAmount(body.reportadoTarjeta ?? body.tarjeta, 0),
    reportado_efectivo: parseAmount(body.reportadoEfectivo ?? body.efectivo ?? body.cierre, 0),
    reportado_usd: parseAmount(body.reportadoUsd ?? body.usd, 0),
    verificado: Boolean(body.verificado),
    notas: trimText(body.notas, TEXT_MAX) || null,
  };
}

/** PATCH estricto: solo escribe las claves presentes en el body. */
export function cajaTurnoPatchPayload(body: CajaTurnoBody, opciones?: { hasta?: string }): Record<string, unknown> {
  const rec = body as Record<string, unknown>;
  const payload: Record<string, unknown> = {};
  if (hasOwn(rec, "fecha")) {
    const fechaRaw = typeof body.fecha === "string" ? body.fecha.trim() : "";
    const hasta = opciones?.hasta ?? yesterdayDayKey();
    if (!isDayKey(fechaRaw) || fechaRaw > hasta) {
      throw new Error("La fecha no es válida");
    }
    payload.fecha = fechaRaw;
  }
  if (hasOwn(rec, "turno")) {
    if (!isCajaTurnoPeriodo(body.turno)) {
      throw new Error("El turno tiene que ser AM o PM");
    }
    payload.turno = body.turno;
  }
  if (hasOwn(rec, "tipo")) {
    payload.tipo = leerTipoTurnoCaja(rec);
  }
  if (hasOwn(rec, "cajero")) {
    payload.cajero = trimText(body.cajero, TEXT_MAX) || null;
  }
  if (hasAny(rec, ["sistemaTarjeta"])) {
    payload.sistema_tarjeta = parseAmount(body.sistemaTarjeta, 0);
  }
  if (hasAny(rec, ["sistemaEfectivo", "apertura"])) {
    payload.sistema_efectivo = parseAmount(body.sistemaEfectivo ?? body.apertura, 0);
  }
  if (hasAny(rec, ["reportadoTarjeta", "tarjeta"])) {
    payload.reportado_tarjeta = parseAmount(body.reportadoTarjeta ?? body.tarjeta, 0);
  }
  if (hasAny(rec, ["reportadoEfectivo", "efectivo", "cierre"])) {
    payload.reportado_efectivo = parseAmount(body.reportadoEfectivo ?? body.efectivo ?? body.cierre, 0);
  }
  if (hasAny(rec, ["reportadoUsd", "usd"])) {
    payload.reportado_usd = parseAmount(body.reportadoUsd ?? body.usd, 0);
  }
  if (hasOwn(rec, "verificado")) {
    payload.verificado = Boolean(body.verificado);
  }
  if (hasOwn(rec, "notas")) {
    payload.notas = trimText(body.notas, TEXT_MAX) || null;
  }
  if (!Object.keys(payload).length) {
    throw new Error("Manda al menos un campo para actualizar");
  }
  return payload;
}

function throwCajaTurnoWriteError(error: { code?: string; message?: string }): never {
  if (error.code === "23505") {
    throw new Error("Ya hay un cierre de ese tipo para esa fecha y turno");
  }
  throw error instanceof Error ? error : new Error(error.message || "No pudimos guardar el turno");
}

async function mapSavedTurno(row: TurnoRow): Promise<CajaTurnoListItem> {
  const mapped = mapTurno({ ...row, tasaUsdDop: (await getCajaParametros()).tasaUsdDop });
  if (!mapped) {
    throw new Error("No pudimos guardar el turno");
  }
  return mapped;
}

async function insertarTurno(payload: Record<string, unknown>) {
  const supabase = getSupabaseAdminClient();
  const completo = await supabase.from("caja_turnos").insert(payload).select(TURNO_SELECT).single();
  if (completo.error && columnaFalta(completo.error)) {
    return supabase.from("caja_turnos").insert(sinColumnas(payload, ["cajero", "anulado", "tipo"])).select(TURNO_SELECT_BASE).single();
  }
  return completo;
}

async function actualizarTurnoRow(id: string, payload: Record<string, unknown>) {
  const supabase = getSupabaseAdminClient();
  const completo = await supabase.from("caja_turnos").update(payload).eq("id", id).select(TURNO_SELECT).maybeSingle();
  if (completo.error && columnaFalta(completo.error)) {
    return supabase
      .from("caja_turnos")
      .update(sinColumnas(payload, ["cajero", "anulado", "anulado_en", "anulado_por", "anulado_motivo", "tipo"]))
      .eq("id", id)
      .select(TURNO_SELECT_BASE)
      .maybeSingle();
  }
  return completo;
}

export async function createCajaTurno(body: CajaTurnoBody, opciones?: { hasta?: string }): Promise<CajaTurnoListItem> {
  const payload = cajaTurnoPayload(body, opciones);
  const { data, error } = await insertarTurno(payload);
  if (error) {
    throwCajaTurnoWriteError(error);
  }
  const turno = await mapSavedTurno(data as TurnoRow);
  await publishAgentEvent("turno.creado", { ...turno });
  return turno;
}

export async function updateCajaTurno(id: string, body: CajaTurnoBody, opciones?: { hasta?: string }): Promise<CajaTurnoListItem> {
  const turnoId = id.trim();
  if (!turnoId) {
    throw new Error("No encontramos el turno");
  }
  const payload = cajaTurnoPatchPayload(body, opciones);
  const { data, error } = await actualizarTurnoRow(turnoId, payload);
  if (error) {
    throwCajaTurnoWriteError(error);
  }
  if (!data) {
    throw new Error("No encontramos el turno");
  }
  const turno = await mapSavedTurno(data as TurnoRow);
  await publishAgentEvent("turno.actualizado", { ...turno });
  return turno;
}

export async function anularCajaTurno(id: string, actor: string, motivo: string): Promise<CajaTurnoListItem> {
  const turnoId = id.trim();
  if (!turnoId) {
    throw new Error("No encontramos el turno");
  }
  const { data, error } = await actualizarTurnoRow(turnoId, {
    anulado: true,
    anulado_en: new Date().toISOString(),
    anulado_por: actor,
    anulado_motivo: trimText(motivo, TEXT_MAX) || null,
    verificado: false,
  });
  if (error) {
    throwCajaTurnoWriteError(error);
  }
  if (!data) {
    throw new Error("No encontramos el turno");
  }
  const turno = await mapSavedTurno(data as TurnoRow);
  await publishAgentEvent("turno.actualizado", { ...turno, anulado: true });
  return turno;
}

export async function listCajaLedger(filters: {
  caja?: Caja | null;
  moneda?: CajaMoneda | null;
}): Promise<CajaLedgerItem[]> {
  const supabase = getSupabaseAdminClient();
  const armar = (campos: string) => {
    let query = supabase.from("caja_ledger").select(campos).order("fecha", { ascending: false }).limit(LIST_MAX);
    if (filters.caja) {
      query = query.eq("caja", filters.caja);
    }
    if (filters.moneda) {
      query = query.eq("moneda", filters.moneda);
    }
    return query;
  };
  let { data, error } = await armar(LEDGER_SELECT);
  if (error && columnaFalta(error)) {
    ({ data, error } = await armar(LEDGER_SELECT_BASE));
  }
  if (error) {
    throw error;
  }
  return ((data ?? []) as unknown as LedgerRow[]).map((row) => mapLedger(row)).filter((row): row is CajaLedgerItem => Boolean(row));
}

type CajaLedgerBody = {
  fecha?: unknown;
  caja?: unknown;
  cajaDestino?: unknown;
  moneda?: unknown;
  tipo?: unknown;
  monto?: unknown;
  concepto?: unknown;
  referencia?: unknown;
  compraId?: unknown;
};

function tipoLedgerDe(value: unknown): CajaLedgerTipo | "traspaso" {
  const raw = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (raw === "traspaso") {
    return "traspaso";
  }
  if (raw === "gasto" || raw === "retiro" || raw === "salida") {
    return "Salida";
  }
  if (raw === "deposito" || raw === "depósito" || raw === "entrada") {
    return "Entrada";
  }
  if (isCajaLedgerTipo(value)) {
    return value;
  }
  return "Entrada";
}

function cajaLedgerPayload(body: CajaLedgerBody) {
  const fechaRaw = typeof body.fecha === "string" ? body.fecha.trim() : "";
  const fecha = isDayKey(fechaRaw) ? fechaRaw : yesterdayDayKey();
  if (!isDayKey(fecha)) {
    throw new Error("La fecha no es válida");
  }
  const caja: Caja = isCaja(body.caja) ? body.caja : "Chica";
  const moneda: CajaMoneda = isCajaMoneda(body.moneda) ? body.moneda : "DOP";
  const tipoRaw = tipoLedgerDe(body.tipo);
  if (tipoRaw === "traspaso") {
    throw new Error("Un traspaso se registra con createTraspasoCaja");
  }
  const tipo: CajaLedgerTipo = tipoRaw;
  if (caja === "Chica" && moneda === "USD") {
    throw new Error("Los USD nunca se mueven a caja chica");
  }
  const monto = parseAmount(body.monto);
  if (!(monto > 0)) {
    throw new Error("El monto tiene que ser mayor que 0");
  }
  const compraId = typeof body.compraId === "string" && body.compraId.trim() ? body.compraId.trim() : null;
  return {
    fecha,
    caja,
    moneda,
    tipo,
    monto,
    concepto: trimText(body.concepto, TEXT_MAX) || null,
    referencia: trimText(body.referencia, TEXT_MAX) || null,
    compra_id: compraId,
  };
}

async function insertarLedger(payload: Record<string, unknown>) {
  const supabase = getSupabaseAdminClient();
  const completo = await supabase.from("caja_ledger").insert(payload).select(LEDGER_SELECT).single();
  if (completo.error && columnaFalta(completo.error)) {
    return supabase.from("caja_ledger").insert(sinColumnas(payload, ["compra_id", "caja_contraparte"])).select(LEDGER_SELECT_BASE).single();
  }
  return completo;
}

async function actualizarLedgerRow(id: string, payload: Record<string, unknown>) {
  const supabase = getSupabaseAdminClient();
  const completo = await supabase.from("caja_ledger").update(payload).eq("id", id).select(LEDGER_SELECT).maybeSingle();
  if (completo.error && columnaFalta(completo.error)) {
    return supabase
      .from("caja_ledger")
      .update(sinColumnas(payload, ["compra_id", "caja_contraparte"]))
      .eq("id", id)
      .select(LEDGER_SELECT_BASE)
      .maybeSingle();
  }
  return completo;
}

function mapSavedLedger(row: LedgerRow): CajaLedgerItem {
  const mapped = mapLedger(row);
  if (!mapped) {
    throw new Error("No pudimos guardar el movimiento");
  }
  return mapped;
}

export async function createCajaLedger(body: CajaLedgerBody): Promise<CajaLedgerItem | CajaLedgerItem[]> {
  if (tipoLedgerDe(body.tipo) === "traspaso" || isCaja(body.cajaDestino)) {
    return createTraspasoCaja(body);
  }
  const payload = cajaLedgerPayload(body);
  const { data, error } = await insertarLedger(payload);
  if (error) {
    throw error;
  }
  const ledger = mapSavedLedger(data as LedgerRow);
  await publishAgentEvent("ledger.creado", { ...ledger });
  return ledger;
}

export async function createTraspasoCaja(body: CajaLedgerBody): Promise<CajaLedgerItem[]> {
  const origen: Caja = isCaja(body.caja) ? body.caja : "Fuerte";
  const destino: Caja = isCaja(body.cajaDestino) ? body.cajaDestino : origen === "Fuerte" ? "Chica" : "Fuerte";
  if (origen === destino) {
    throw new Error("El traspaso tiene que ir a la otra caja");
  }
  const salida = cajaLedgerPayload({ ...body, caja: origen, tipo: "Salida" });
  const entrada = cajaLedgerPayload({ ...body, caja: destino, tipo: "Entrada" });
  const { data: dataSalida, error: errorSalida } = await insertarLedger({ ...salida, caja_contraparte: destino });
  if (errorSalida) {
    throw errorSalida;
  }
  const { data: dataEntrada, error: errorEntrada } = await insertarLedger({ ...entrada, caja_contraparte: origen });
  if (errorEntrada) {
    throw errorEntrada;
  }
  const items = [mapSavedLedger(dataSalida as LedgerRow), mapSavedLedger(dataEntrada as LedgerRow)];
  for (const ledger of items) {
    await publishAgentEvent("ledger.creado", { ...ledger });
  }
  return items;
}

export async function updateCajaLedger(id: string, body: CajaLedgerBody): Promise<CajaLedgerItem> {
  const ledgerId = id.trim();
  if (!ledgerId) {
    throw new Error("No encontramos el movimiento");
  }
  const payload = cajaLedgerPayload(body);
  const { data, error } = await actualizarLedgerRow(ledgerId, payload);
  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error("No encontramos el movimiento");
  }
  const ledger = mapSavedLedger(data as LedgerRow);
  await publishAgentEvent("ledger.actualizado", { ...ledger });
  return ledger;
}

export async function deleteCajaLedger(id: string): Promise<void> {
  const ledgerId = id.trim();
  if (!ledgerId) {
    throw new Error("No encontramos el movimiento");
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("caja_ledger").delete().eq("id", ledgerId).select("id").maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new Error("No encontramos el movimiento");
  }
  await publishAgentEvent("ledger.eliminado", { id: ledgerId });
}
