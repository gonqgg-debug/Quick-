import { addDaysToDayKey, calendarDayKey, isDayKey, todayDayKey } from "@/lib/local-day";
import { RrhhError, optionalDay, optionalUuid, requireDay, requireMoney, requireText, textOrNull } from "@/lib/rrhh-shared";

export const LEGAL_CATEGORIAS = [
  { id: "corporativo_fiscal", label: "Corporativo y fiscal" },
  { id: "comercial_locales", label: "Comercial y locales" },
  { id: "laboral", label: "Laboral (desde RRHH)" },
] as const;

export type LegalCategoria = (typeof LEGAL_CATEGORIAS)[number]["id"];

export const LEGAL_DOC_ESTADOS = [
  { id: "vigente", label: "Vigente" },
  { id: "vencido", label: "Vencido" },
  { id: "archivado", label: "Archivado" },
] as const;

export type LegalDocEstatus = (typeof LEGAL_DOC_ESTADOS)[number]["id"];

export const PRESTAMO_MONEDAS = [
  { id: "DOP", label: "DOP" },
  { id: "USD", label: "USD" },
] as const;

export type PrestamoMoneda = (typeof PRESTAMO_MONEDAS)[number]["id"];

export const PRESTAMO_FRECUENCIAS = [
  { id: "semanal", label: "Semanal" },
  { id: "quincenal", label: "Quincenal" },
  { id: "mensual", label: "Mensual" },
] as const;

export type PrestamoFrecuencia = (typeof PRESTAMO_FRECUENCIAS)[number]["id"];

export const PRESTAMO_ESTADOS = [
  { id: "vigente", label: "Vigente" },
  { id: "saldado", label: "Saldado" },
] as const;

export type PrestamoEstatus = (typeof PRESTAMO_ESTADOS)[number]["id"];

export const ALERTAS_VENCIMIENTO = [
  { id: "vencidos", label: "Vencidos", dias: 0 },
  { id: "15", label: "15 días", dias: 15 },
  { id: "30", label: "30 días", dias: 30 },
  { id: "60", label: "60 días", dias: 60 },
] as const;

export type AlertaVencimiento = (typeof ALERTAS_VENCIMIENTO)[number]["id"];

export type VencimientoInfo = {
  nivel: "ok" | "60" | "30" | "15" | "vencido";
  etiqueta: string;
  dias: number | null;
};

export type LegalDocumento = {
  id: string;
  titulo: string;
  categoria: LegalCategoria;
  numeroReferencia: string | null;
  entidad: string | null;
  fechaEmision: string | null;
  fechaVencimiento: string | null;
  estatus: LegalDocEstatus;
  notas: string | null;
  filename: string | null;
  mime: string | null;
  tieneArchivo: boolean;
  origen: "legal" | "rrhh";
  empleadoId: string | null;
  empleadoNombre: string | null;
  vencimiento: VencimientoInfo;
  creadoEn: string;
};

export type PrestamoPago = {
  id: string;
  prestamoId: string;
  fecha: string;
  monto: number;
  capital: number | null;
  interes: number | null;
  nota: string | null;
  filename: string | null;
  tieneArchivo: boolean;
  creadoEn: string;
};

export type Prestamo = {
  id: string;
  acreedor: string;
  concepto: string | null;
  montoOriginal: number;
  moneda: PrestamoMoneda;
  tasaInteres: number | null;
  cuotaPeriodica: number | null;
  frecuencia: PrestamoFrecuencia;
  diaPago: number | null;
  fechaInicio: string;
  fechaVencimiento: string | null;
  saldoPendiente: number;
  estatus: PrestamoEstatus;
  notas: string | null;
  filename: string | null;
  tieneArchivo: boolean;
  proximoVencimiento: string | null;
  cuotaMensualEq: number;
  pagos: PrestamoPago[];
  creadoEn: string;
};

export type PrestamosResumen = {
  deudaVigenteDop: number;
  deudaVigenteUsd: number;
  cuotasMensualesDop: number;
  cuotasMensualesUsd: number;
  proximos: Array<{ id: string; acreedor: string; fecha: string; cuota: number; moneda: PrestamoMoneda }>;
};

function inList<T extends string>(value: unknown, ids: readonly { id: T }[]): T | null {
  if (typeof value !== "string") {
    return null;
  }
  return ids.some((item) => item.id === value) ? (value as T) : null;
}

export function parseLegalCategoria(value: unknown): LegalCategoria | null {
  return inList(value, LEGAL_CATEGORIAS);
}

export function parseLegalEstatus(value: unknown): LegalDocEstatus | null {
  return inList(value, LEGAL_DOC_ESTADOS);
}

export function parseAlerta(value: unknown): AlertaVencimiento | null {
  return inList(value, ALERTAS_VENCIMIENTO);
}

export function parseMoneda(value: unknown): PrestamoMoneda | null {
  return inList(value, PRESTAMO_MONEDAS);
}

export function parsePrestamoFrecuencia(value: unknown): PrestamoFrecuencia | null {
  return inList(value, PRESTAMO_FRECUENCIAS);
}

export function parsePrestamoEstatus(value: unknown): PrestamoEstatus | null {
  return inList(value, PRESTAMO_ESTADOS);
}

export function vencimientoDe(fechaVencimiento: string | null, hoy = todayDayKey()): VencimientoInfo {
  if (!fechaVencimiento || !isDayKey(fechaVencimiento)) {
    return { nivel: "ok", etiqueta: "Sin vencimiento", dias: null };
  }
  const dias = Math.round((Date.parse(`${fechaVencimiento}T00:00:00Z`) - Date.parse(`${hoy}T00:00:00Z`)) / 86_400_000);
  if (dias < 0) {
    return { nivel: "vencido", etiqueta: "Vencido", dias };
  }
  if (dias <= 15) {
    return { nivel: "15", etiqueta: `Vence en ${dias} día${dias === 1 ? "" : "s"}`, dias };
  }
  if (dias <= 30) {
    return { nivel: "30", etiqueta: `Vence en ${dias} días`, dias };
  }
  if (dias <= 60) {
    return { nivel: "60", etiqueta: `Vence en ${dias} días`, dias };
  }
  return { nivel: "ok", etiqueta: "Vigente", dias };
}

export function cuotaMensualEq(cuota: number | null, frecuencia: PrestamoFrecuencia): number {
  if (!(cuota && cuota > 0)) {
    return 0;
  }
  if (frecuencia === "semanal") {
    return Math.round(((cuota * 52) / 12) * 100) / 100;
  }
  if (frecuencia === "quincenal") {
    return Math.round(cuota * 2 * 100) / 100;
  }
  return cuota;
}

export function proximoVencimientoDe(input: {
  fechaInicio: string;
  fechaVencimiento: string | null;
  diaPago: number | null;
  frecuencia: PrestamoFrecuencia;
  estatus: PrestamoEstatus;
  hoy?: string;
}): string | null {
  if (input.estatus !== "vigente") {
    return null;
  }
  const hoy = input.hoy ?? todayDayKey();
  if (input.fechaVencimiento && input.fechaVencimiento < hoy) {
    return input.fechaVencimiento;
  }
  const dia = input.diaPago && input.diaPago >= 1 && input.diaPago <= 31 ? input.diaPago : Number(input.fechaInicio.slice(8, 10));
  if (!Number.isInteger(dia) || dia < 1) {
    return input.fechaVencimiento;
  }
  const year = Number(hoy.slice(0, 4));
  const month = Number(hoy.slice(5, 7));
  const clamp = (y: number, m: number, d: number) => {
    const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
    const day = Math.min(d, last);
    return `${y}-${String(m).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  };
  let candidate = clamp(year, month, dia);
  if (candidate < hoy) {
    const nextMonth = month === 12 ? 1 : month + 1;
    const nextYear = month === 12 ? year + 1 : year;
    candidate = clamp(nextYear, nextMonth, dia);
  }
  if (input.frecuencia === "quincenal") {
    const second = clamp(year, month, Math.min(dia + 15, 28));
    if (second >= hoy && second < candidate) {
      candidate = second;
    }
  }
  if (input.frecuencia === "semanal") {
    return addDaysToDayKey(hoy, 7 - ((new Date(`${hoy}T00:00:00Z`).getUTCDay() + 6) % 7) || 7);
  }
  if (input.fechaVencimiento && candidate > input.fechaVencimiento) {
    return input.fechaVencimiento;
  }
  return candidate;
}

export function requireCategoriaEditable(value: unknown): Exclude<LegalCategoria, "laboral"> {
  const categoria = parseLegalCategoria(value);
  if (!categoria || categoria === "laboral") {
    throw new RrhhError("La categoría tiene que ser corporativo_fiscal o comercial_locales");
  }
  return categoria;
}

export function optionalInt(value: unknown, min: number, max: number, label: string): number | null {
  if (value == null || value === "") {
    return null;
  }
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isInteger(n) || n < min || n > max) {
    throw new RrhhError(`${label} tiene que ser un entero entre ${min} y ${max}`);
  }
  return n;
}

export { RrhhError, optionalDay, optionalUuid, requireDay, requireMoney, requireText, textOrNull, calendarDayKey };
