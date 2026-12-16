import { createMetaMensual, getParametrosConfig, parseParametrosPatch, updateMetaMensual, updateParametrosConfig } from "@/lib/admin-parametros";
import { monthStartFromInput } from "@/lib/admin-parametros-shared";
import { parsePrice } from "@/lib/catalog-import";
import { updateCajaParametros, type CajaParametros } from "@/lib/caja";
import { FichaError, esEsquemaPendiente } from "@/lib/fichas-shared";
import { isDayKey } from "@/lib/local-day";
import { toMoney } from "@/lib/money";
import {
  marcarRevertido,
  leerCambioAgente,
  registrarCambiosAgente,
  type AprobacionSensible,
  type CambioAgente,
} from "@/lib/agent-sensible";
import { getSupabaseAdminClient } from "@/lib/supabase";

const DIAS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"] as const;
const CUENTAS = ["caja_fuerte_dop", "caja_fuerte_usd", "caja_chica_dop", "banco_dop", "disashop_dop"] as const;
const ROLES_USUARIO = ["admin", "cajero", "bodega", "supervisor"] as const;

export type DiaPeso = (typeof DIAS)[number];
export type CuentaSaldo = (typeof CUENTAS)[number];

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function num(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const parsed = typeof value === "number" ? value : typeof value === "string" ? Number(value.replace(",", ".")) : NaN;
  return Number.isFinite(parsed) ? parsed : null;
}

function mesKey(value: unknown): string {
  const mes = monthStartFromInput(value) ?? (typeof value === "string" && /^\d{4}-\d{2}$/.test(value) ? `${value}-01` : null);
  if (!mes) {
    throw new FichaError("El mes no es válido");
  }
  return mes.slice(0, 10);
}

export function parsePesosDia(value: unknown): Record<DiaPeso, number> | null {
  if (value == null) {
    return null;
  }
  if (typeof value !== "object" || Array.isArray(value)) {
    throw new FichaError("pesosDia tiene que ser un objeto con lunes a domingo");
  }
  const row = value as Record<string, unknown>;
  const pesos = {} as Record<DiaPeso, number>;
  let suma = 0;
  for (const dia of DIAS) {
    const n = num(row[dia]);
    if (n == null || n < 0) {
      throw new FichaError(`El peso de ${dia} no es válido`);
    }
    pesos[dia] = n;
    suma += n;
  }
  if (Math.abs(suma - 1) > 0.02 && Math.abs(suma - 100) > 0.2) {
    throw new FichaError("Los pesos del día tienen que sumar 1 o 100");
  }
  if (suma > 2) {
    for (const dia of DIAS) {
      pesos[dia] = pesos[dia] / 100;
    }
  }
  return pesos;
}

export function parseDiasCerrados(value: unknown): string[] {
  if (value == null) {
    return [];
  }
  const lista = Array.isArray(value) ? value : [value];
  const dias: string[] = [];
  for (const item of lista) {
    const fecha = typeof item === "string" ? item.trim().slice(0, 10) : "";
    if (!isDayKey(fecha)) {
      throw new FichaError("Cada día cerrado tiene que ser YYYY-MM-DD");
    }
    if (!dias.includes(fecha)) {
      dias.push(fecha);
    }
  }
  return dias;
}

export async function guardarMetaMes(
  body: Record<string, unknown>,
  actor: string,
  aprobacion: AprobacionSensible
) {
  const mes = mesKey(body.mes);
  const metaRaw = body.meta ?? body.monto ?? body.metaMensual;
  const metaParsed = typeof metaRaw === "number" ? metaRaw : typeof metaRaw === "string" ? parsePrice(metaRaw) : null;
  const meta = metaParsed == null ? null : toMoney(metaParsed);
  const pesosDia = "pesosDia" in body ? parsePesosDia(body.pesosDia) : undefined;
  const diasCerrados = "diasCerrados" in body ? parseDiasCerrados(body.diasCerrados) : undefined;
  const supabase = getSupabaseAdminClient();
  const previo = await supabase.from("metas_mensuales").select("mes, meta, pesos_dia, dias_cerrados").eq("mes", mes).maybeSingle();
  if (previo.error && !esEsquemaPendiente(previo.error)) {
    throw previo.error;
  }
  const antes = {
    meta: previo.data ? toMoney(previo.data.meta) : null,
    pesosDia: previo.data?.pesos_dia ?? null,
    diasCerrados: previo.data?.dias_cerrados ?? [],
  };
  if (meta != null) {
    if (previo.data) {
      await updateMetaMensual(mes, meta);
    } else {
      await createMetaMensual(mes, meta);
    }
  } else if (!previo.data) {
    throw new FichaError("La meta tiene que ser mayor que 0");
  }
  const payload: Record<string, unknown> = {};
  if (pesosDia) {
    payload.pesos_dia = pesosDia;
  }
  if (diasCerrados) {
    payload.dias_cerrados = diasCerrados;
  }
  if (Object.keys(payload).length) {
    const { error } = await supabase.from("metas_mensuales").update(payload).eq("mes", mes);
    if (error && !esEsquemaPendiente(error)) {
      throw error;
    }
  }
  const despues = {
    meta: meta ?? antes.meta,
    pesosDia: pesosDia ?? antes.pesosDia,
    diasCerrados: diasCerrados ?? antes.diasCerrados,
  };
  const cambios = await registrarCambiosAgente("meta", mes, actor, antes, despues, aprobacion);
  return { mes: mes.slice(0, 7), ...despues, cambios };
}

export async function listarPresupuestos(mes: string) {
  const inicio = mesKey(mes);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("presupuestos").select("id, mes, categoria, cuenta, monto, notas, creado_por, creado_en").eq("mes", inicio).order("categoria");
  if (error) {
    throw error;
  }
  const items = (data ?? []).map((row) => ({
    id: String(row.id),
    mes: String(row.mes).slice(0, 7),
    categoria: String(row.categoria),
    cuenta: text(row.cuenta),
    monto: toMoney(row.monto),
    notas: text(row.notas),
    creadoPor: text(row.creado_por),
  }));
  const fin = inicio.slice(0, 8) + "31";
  const compras = await supabase.from("compras").select("monto, notas_credito, fecha").gte("fecha", inicio).lte("fecha", fin);
  const gastado = toMoney(
    (compras.data ?? []).reduce((sum, row) => sum + toMoney(row.monto) - toMoney(row.notas_credito), 0)
  );
  const presupuesto = toMoney(items.reduce((sum, item) => sum + item.monto, 0));
  return {
    mes: inicio.slice(0, 7),
    items,
    ejecucion: { presupuesto, gastado, restante: toMoney(presupuesto - gastado) },
  };
}

export async function crearPresupuesto(body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const mes = mesKey(body.mes);
  const categoria = text(body.categoria);
  if (!categoria) {
    throw new FichaError("Manda la categoría");
  }
  const monto = num(body.monto);
  if (monto == null || monto < 0) {
    throw new FichaError("El monto no es válido");
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("presupuestos")
    .insert({
      mes,
      categoria,
      cuenta: text(body.cuenta),
      monto: toMoney(monto),
      notas: text(body.notas),
      creado_por: actor,
    })
    .select("id, mes, categoria, cuenta, monto, notas")
    .single();
  if (error) {
    throw error;
  }
  const item = {
    id: String(data.id),
    mes: String(data.mes).slice(0, 7),
    categoria: String(data.categoria),
    cuenta: text(data.cuenta),
    monto: toMoney(data.monto),
    notas: text(data.notas),
  };
  await registrarCambiosAgente("presupuesto", item.id, actor, { monto: null }, { monto: item.monto, categoria: item.categoria }, aprobacion);
  return item;
}

export async function actualizarPresupuesto(id: string, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const supabase = getSupabaseAdminClient();
  const actual = await supabase.from("presupuestos").select("id, mes, categoria, cuenta, monto, notas").eq("id", id).maybeSingle();
  if (actual.error) {
    throw actual.error;
  }
  if (!actual.data) {
    throw new FichaError("No encontramos ese presupuesto", 404);
  }
  const payload: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if ("categoria" in body) {
    const categoria = text(body.categoria);
    if (!categoria) {
      throw new FichaError("La categoría no puede quedar vacía");
    }
    payload.categoria = categoria;
  }
  if ("cuenta" in body) {
    payload.cuenta = text(body.cuenta);
  }
  if ("monto" in body) {
    const monto = num(body.monto);
    if (monto == null || monto < 0) {
      throw new FichaError("El monto no es válido");
    }
    payload.monto = toMoney(monto);
  }
  if ("notas" in body) {
    payload.notas = text(body.notas);
  }
  const { data, error } = await supabase.from("presupuestos").update(payload).eq("id", id).select("id, mes, categoria, cuenta, monto, notas").maybeSingle();
  if (error) {
    throw error;
  }
  const despues = {
    categoria: String(data?.categoria),
    cuenta: text(data?.cuenta),
    monto: toMoney(data?.monto),
    notas: text(data?.notas),
  };
  await registrarCambiosAgente(
    "presupuesto",
    id,
    actor,
    { categoria: actual.data.categoria, cuenta: actual.data.cuenta, monto: toMoney(actual.data.monto), notas: actual.data.notas },
    despues,
    aprobacion
  );
  return { id, mes: String(data?.mes).slice(0, 7), ...despues };
}

export async function borrarPresupuesto(id: string, actor: string, aprobacion: AprobacionSensible) {
  const supabase = getSupabaseAdminClient();
  const actual = await supabase.from("presupuestos").select("id, categoria, monto").eq("id", id).maybeSingle();
  if (!actual.data) {
    throw new FichaError("No encontramos ese presupuesto", 404);
  }
  const { error } = await supabase.from("presupuestos").delete().eq("id", id);
  if (error) {
    throw error;
  }
  await registrarCambiosAgente("presupuesto", id, actor, { monto: toMoney(actual.data.monto), categoria: actual.data.categoria }, { monto: null }, aprobacion);
}

export async function listarBalances() {
  const { getAsignacionSugerida, getCajaParametros } = await import("@/lib/caja");
  const [parametros, asignacion, ajustes] = await Promise.all([
    getCajaParametros(),
    getAsignacionSugerida(),
    listarAjustes(),
  ]);
  return {
    saldosIniciales: {
      cajaFuerteDop: parametros.saldoInicialCajaFuerteDop,
      cajaFuerteUsd: parametros.saldoInicialCajaFuerteUsd,
      cajaChicaDop: parametros.saldoInicialCajaChicaDop,
      bancoDop: parametros.saldoInicialBancoDop ?? 0,
      disashopDop: parametros.saldoInicialDisashopDop ?? 0,
    },
    balances: {
      chicaDop: asignacion.saldoEsperadoChica,
      fuerteDop: asignacion.saldoEsperadoFuerteAntes,
      fuerteUsd: asignacion.usdEnFuerte,
    },
    ajustes,
  };
}

async function listarAjustes() {
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from("caja_ajustes").select("id, cuenta, fecha, monto, motivo, actor, creado_en").order("creado_en", { ascending: false }).limit(50);
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => ({
      id: String(row.id),
      cuenta: String(row.cuenta),
      fecha: String(row.fecha).slice(0, 10),
      monto: toMoney(row.monto),
      motivo: String(row.motivo),
      actor: String(row.actor),
    }));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

const CAMPO_SALDO: Record<CuentaSaldo, keyof CajaParametros> = {
  caja_fuerte_dop: "saldoInicialCajaFuerteDop",
  caja_fuerte_usd: "saldoInicialCajaFuerteUsd",
  caja_chica_dop: "saldoInicialCajaChicaDop",
  banco_dop: "saldoInicialBancoDop",
  disashop_dop: "saldoInicialDisashopDop",
};

export async function ajustarBalance(body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const cuenta = text(body.cuenta) as CuentaSaldo | null;
  if (!cuenta || !CUENTAS.includes(cuenta)) {
    throw new FichaError("La cuenta tiene que ser caja_fuerte_dop, caja_fuerte_usd, caja_chica_dop, banco_dop o disashop_dop");
  }
  const { getCajaParametros } = await import("@/lib/caja");
  const parametros = await getCajaParametros();
  const campo = CAMPO_SALDO[cuenta];
  const actual = Number(parametros[campo] ?? 0);
  let siguiente = actual;
  if ("saldoInicial" in body) {
    const saldo = num(body.saldoInicial);
    if (saldo == null) {
      throw new FichaError("El saldo inicial no es válido");
    }
    siguiente = toMoney(saldo);
  } else if ("ajuste" in body) {
    const ajuste = num(body.ajuste);
    if (ajuste == null) {
      throw new FichaError("El ajuste no es válido");
    }
    siguiente = toMoney(actual + ajuste);
    const supabase = getSupabaseAdminClient();
    const fecha = typeof body.fecha === "string" && isDayKey(body.fecha) ? body.fecha : new Date().toISOString().slice(0, 10);
    await supabase.from("caja_ajustes").insert({
      cuenta,
      fecha,
      monto: toMoney(ajuste),
      motivo: aprobacion.motivo,
      actor,
    });
  } else {
    throw new FichaError("Manda saldoInicial o ajuste");
  }
  await updateCajaParametros({ [campo]: siguiente });
  await registrarCambiosAgente("balance", cuenta, actor, { saldo: actual }, { saldo: siguiente }, aprobacion);
  return listarBalances();
}

export async function listarUsuarios() {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("operacion_usuarios").select("id, nombre, rol, activo, notas").order("nombre");
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    nombre: String(row.nombre),
    rol: String(row.rol),
    activo: row.activo !== false,
    notas: text(row.notas),
  }));
}

export async function guardarUsuario(id: string | null, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const supabase = getSupabaseAdminClient();
  const nombre = text(body.nombre);
  const rol = text(body.rol);
  if (id == null && !nombre) {
    throw new FichaError("Manda el nombre");
  }
  if (rol && !ROLES_USUARIO.includes(rol as (typeof ROLES_USUARIO)[number])) {
    throw new FichaError("El rol tiene que ser admin, cajero, bodega o supervisor");
  }
  const payload: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if (nombre) {
    payload.nombre = nombre;
  }
  if (rol) {
    payload.rol = rol;
  }
  if ("activo" in body) {
    payload.activo = body.activo !== false;
  }
  if ("notas" in body) {
    payload.notas = text(body.notas);
  }
  if (id) {
    const antes = await supabase.from("operacion_usuarios").select("id, nombre, rol, activo, notas").eq("id", id).maybeSingle();
    if (!antes.data) {
      throw new FichaError("No encontramos ese usuario", 404);
    }
    const { data, error } = await supabase.from("operacion_usuarios").update(payload).eq("id", id).select("id, nombre, rol, activo, notas").maybeSingle();
    if (error) {
      throw error;
    }
    await registrarCambiosAgente("usuario", id, actor, antes.data as Record<string, unknown>, data as Record<string, unknown>, aprobacion);
    return data;
  }
  if (!nombre || !rol) {
    throw new FichaError("Manda nombre y rol");
  }
  const { data, error } = await supabase
    .from("operacion_usuarios")
    .insert({ nombre, rol, activo: body.activo !== false, notas: text(body.notas) })
    .select("id, nombre, rol, activo, notas")
    .single();
  if (error) {
    throw error;
  }
  await registrarCambiosAgente("usuario", String(data.id), actor, { nombre: null }, { nombre: data.nombre, rol: data.rol }, aprobacion);
  return data;
}

export async function listarTiendas() {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("tiendas").select("id, clave, nombre, activa, notas").order("nombre");
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    clave: String(row.clave),
    nombre: String(row.nombre),
    activa: row.activa !== false,
    notas: text(row.notas),
  }));
}

export async function guardarTienda(id: string | null, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const supabase = getSupabaseAdminClient();
  const payload: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if ("clave" in body || id == null) {
    const clave = text(body.clave);
    if (!clave) {
      throw new FichaError("Manda la clave de la tienda");
    }
    payload.clave = clave;
  }
  if ("nombre" in body || id == null) {
    const nombre = text(body.nombre);
    if (!nombre) {
      throw new FichaError("Manda el nombre de la tienda");
    }
    payload.nombre = nombre;
  }
  if ("activa" in body) {
    payload.activa = body.activa !== false;
  }
  if ("notas" in body) {
    payload.notas = text(body.notas);
  }
  if (id) {
    const antes = await supabase.from("tiendas").select("id, clave, nombre, activa, notas").eq("id", id).maybeSingle();
    if (!antes.data) {
      throw new FichaError("No encontramos esa tienda", 404);
    }
    const { data, error } = await supabase.from("tiendas").update(payload).eq("id", id).select("id, clave, nombre, activa, notas").maybeSingle();
    if (error) {
      throw error;
    }
    await registrarCambiosAgente("tienda", id, actor, antes.data as Record<string, unknown>, data as Record<string, unknown>, aprobacion);
    return data;
  }
  const { data, error } = await supabase.from("tiendas").insert(payload).select("id, clave, nombre, activa, notas").single();
  if (error) {
    throw error;
  }
  await registrarCambiosAgente("tienda", String(data.id), actor, { clave: null }, { clave: data.clave, nombre: data.nombre }, aprobacion);
  return data;
}

export async function leerAjustes() {
  const [parametros, caja] = await Promise.all([getParametrosConfig(), (await import("@/lib/caja")).getCajaParametros()]);
  return { parametros, caja };
}

export async function guardarAjustes(body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const antes = await leerAjustes();
  if (body.parametros && typeof body.parametros === "object") {
    const parsed = parseParametrosPatch(body.parametros as Record<string, unknown>);
    if (!parsed.ok) {
      throw new FichaError(parsed.message);
    }
    await updateParametrosConfig(parsed.data);
  }
  if (body.caja && typeof body.caja === "object") {
    await updateCajaParametros(body.caja as Partial<CajaParametros>);
  }
  const despues = await leerAjustes();
  await registrarCambiosAgente("ajustes", "general", actor, antes as unknown as Record<string, unknown>, despues as unknown as Record<string, unknown>, aprobacion);
  return despues;
}

export async function listarHistorial(filtro: { entidad?: string | null; entidadId?: string | null }) {
  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("agent_cambios")
    .select("id, entidad, entidad_id, actor, aprobado_por, motivo, campo, antes, despues, revertido_en, revertido_por, creado_en")
    .order("creado_en", { ascending: false })
    .limit(100);
  if (filtro.entidad) {
    query = query.eq("entidad", filtro.entidad);
  }
  if (filtro.entidadId) {
    query = query.eq("entidad_id", filtro.entidadId);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return data ?? [];
}

export async function revertirCambio(id: string, actor: string, aprobacion: AprobacionSensible): Promise<CambioAgente> {
  const cambio = await leerCambioAgente(id);
  if (cambio.revertidoEn) {
    throw new FichaError("Ese cambio ya se revirtió");
  }
  const valor = cambio.antes;
  switch (cambio.entidad) {
    case "meta": {
      const mes = cambio.entidadId;
      if (cambio.campo === "meta" && typeof valor === "number") {
        await updateMetaMensual(mes, valor);
      } else {
        const payload: Record<string, unknown> = {};
        if (cambio.campo === "pesosDia") {
          payload.pesos_dia = valor;
        }
        if (cambio.campo === "diasCerrados") {
          payload.dias_cerrados = valor;
        }
        const supabase = getSupabaseAdminClient();
        await supabase.from("metas_mensuales").update(payload).eq("mes", mes);
      }
      break;
    }
    case "presupuesto": {
      const supabase = getSupabaseAdminClient();
      if (cambio.campo === "monto" && cambio.despues != null && valor == null) {
        await supabase.from("presupuestos").delete().eq("id", cambio.entidadId);
      } else if (cambio.campo === "monto" && valor == null) {
        break;
      } else {
        await supabase.from("presupuestos").update({ [cambio.campo === "monto" ? "monto" : cambio.campo]: valor }).eq("id", cambio.entidadId);
      }
      break;
    }
    case "balance": {
      const campo = CAMPO_SALDO[cambio.entidadId as CuentaSaldo];
      if (campo && typeof valor === "number") {
        await updateCajaParametros({ [campo]: valor });
      }
      break;
    }
    case "usuario": {
      const supabase = getSupabaseAdminClient();
      if (cambio.campo === "nombre" && valor == null) {
        await supabase.from("operacion_usuarios").delete().eq("id", cambio.entidadId);
      } else {
        await supabase.from("operacion_usuarios").update({ [cambio.campo]: valor }).eq("id", cambio.entidadId);
      }
      break;
    }
    case "tienda": {
      const supabase = getSupabaseAdminClient();
      if (cambio.campo === "clave" && valor == null) {
        await supabase.from("tiendas").delete().eq("id", cambio.entidadId);
      } else {
        await supabase.from("tiendas").update({ [cambio.campo]: valor }).eq("id", cambio.entidadId);
      }
      break;
    }
    default:
      throw new FichaError(`No sabemos revertir un cambio de ${cambio.entidad}`);
  }
  const revertido = await marcarRevertido(id, actor);
  await registrarCambiosAgente(
    cambio.entidad,
    cambio.entidadId,
    actor,
    { [cambio.campo]: cambio.despues },
    { [cambio.campo]: cambio.antes },
    aprobacion
  );
  return revertido;
}

export async function guardarTurnoAgente(id: string | null, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const { anularCajaTurno, createCajaTurno, listCajaTurnos, updateCajaTurno } = await import("@/lib/admin-caja");
  const { todayDayKey } = await import("@/lib/local-day");
  const hasta = todayDayKey();
  if (id && body.anulado === true) {
    const turno = await anularCajaTurno(id, actor, aprobacion.motivo);
    await registrarCambiosAgente("turno", id, actor, { anulado: false }, { anulado: true }, aprobacion);
    return turno;
  }
  const turno = id ? await updateCajaTurno(id, body, { hasta }) : await createCajaTurno(body, { hasta });
  await registrarCambiosAgente("turno", turno.id, actor, { id: id ?? null }, { id: turno.id, fecha: turno.fecha }, aprobacion);
  return turno;
}

export async function guardarLedgerAgente(id: string | null, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const { createCajaLedger, deleteCajaLedger, updateCajaLedger } = await import("@/lib/admin-caja");
  if (id && body.borrar === true) {
    await deleteCajaLedger(id);
    await registrarCambiosAgente("ledger", id, actor, { id }, { id: null }, aprobacion);
    return { id, eliminado: true };
  }
  const ledger = id ? await updateCajaLedger(id, body) : await createCajaLedger(body);
  const entidadId = Array.isArray(ledger) ? ledger[0]?.id : ledger.id;
  await registrarCambiosAgente("ledger", String(entidadId), actor, { id: id ?? null }, { id: entidadId }, aprobacion);
  return ledger;
}

export async function borrarLedgerAgente(id: string, actor: string, aprobacion: AprobacionSensible) {
  const { deleteCajaLedger } = await import("@/lib/admin-caja");
  await deleteCajaLedger(id);
  await registrarCambiosAgente("ledger", id, actor, { id }, { id: null }, aprobacion);
}

export async function guardarVentaAgente(body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible | null) {
  const { parseVentaInput, upsertVentaDiaria } = await import("@/lib/admin-ventas");
  const parsed = parseVentaInput(body);
  if (parsed.anteriorAAyer && !aprobacion) {
    throw new FichaError('Corregir una venta anterior a ayer es sensible: manda aprobadoPor: "gonzalo" y un motivo de al menos 3 caracteres', 403);
  }
  const venta = await upsertVentaDiaria(parsed.fecha, parsed.monto);
  await registrarCambiosAgente("venta", parsed.fecha, actor, { monto: null }, { monto: parsed.monto }, aprobacion);
  return venta;
}

export async function borrarCompraAgente(id: string, actor: string, aprobacion: AprobacionSensible) {
  const { deleteCompra } = await import("@/lib/admin-compras");
  const compra = await deleteCompra(id, actor, aprobacion.motivo);
  await registrarCambiosAgente("compra", id, actor, { id, monto: compra.monto }, { id: null }, aprobacion);
  return compra;
}

export async function guardarBancoAgente(id: string, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const { actualizarMovimientoBanco } = await import("@/lib/banco");
  const movimiento = await actualizarMovimientoBanco(id, body);
  await registrarCambiosAgente("banco", id, actor, { id }, { ...body }, aprobacion);
  return movimiento;
}

export async function borrarBancoAgente(id: string, actor: string, aprobacion: AprobacionSensible) {
  const { borrarMovimientoBanco } = await import("@/lib/banco");
  await borrarMovimientoBanco(id);
  await registrarCambiosAgente("banco", id, actor, { id }, { id: null }, aprobacion);
}

export async function corregirMovimientoAgente(id: string, body: Record<string, unknown>, actor: string, aprobacion: AprobacionSensible) {
  const { corregirMovimiento } = await import("@/lib/inventario");
  const resultado = await corregirMovimiento(id, { ...body, motivo: aprobacion.motivo }, actor);
  await registrarCambiosAgente("movimiento", id, actor, { id }, { ...resultado }, aprobacion);
  return resultado;
}

export async function reabrirConteoAgente(id: string, actor: string, aprobacion: AprobacionSensible) {
  const { reabrirConteoSesion } = await import("@/lib/inventario");
  const conteo = await reabrirConteoSesion(id, actor);
  await registrarCambiosAgente("conteo", id, actor, { estado: "cerrada" }, { estado: "abierta" }, aprobacion);
  return conteo;
}

export async function actualizarNivelesAgente(body: Record<string, unknown>, actor: string) {
  const { actualizarNivelesBloque } = await import("@/lib/inventario");
  const items = await actualizarNivelesBloque(body.items ?? body.productos, actor);
  await registrarCambiosAgente("niveles", "bloque", actor, { count: 0 }, { count: items.length });
  return items;
}
