import { isUuid } from "@/lib/facturas-shared";
import { calendarDayKey, isDayKey, todayDayKey } from "@/lib/local-day";
import { toMoney } from "@/lib/money";
import {
  calcularLiquidacion,
  calcularNominaLinea,
  diasTrabajados,
  semaforoPrueba,
  type FrecuenciaPago,
  type LiquidacionEstimada,
  type NominaCalculo,
  type PayrollConfig,
  type SemaforoPrueba,
} from "@/lib/payroll-config";

export {
  calcularLiquidacion,
  calcularNominaLinea,
  DIAS_PERIODO_PRUEBA,
  diasTrabajados,
  mergePayrollConfig,
  PAYROLL_CONFIG_DOC,
  PAYROLL_DEFAULTS,
  recalcNominaConMontos,
  roundMoney,
  salarioBaseDelPeriodo,
  semaforoPrueba,
  type FrecuenciaPago,
  type LiquidacionEstimada,
  type NominaCalculo,
  type NominaIngresos,
  type NominaOtrasDeducciones,
  type PayrollConfig,
  type SemaforoPrueba,
} from "@/lib/payroll-config";

export class RrhhError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export const EMPLEADO_ESTADOS = [
  { id: "activo", label: "Activo" },
  { id: "inactivo", label: "Inactivo" },
  { id: "desvinculado", label: "Desvinculado" },
] as const;

export type EmpleadoEstatus = (typeof EMPLEADO_ESTADOS)[number]["id"];

export const FRECUENCIAS_PAGO = [
  { id: "quincenal", label: "Quincenal" },
  { id: "mensual", label: "Mensual" },
] as const;

export const EMPLEADO_DOC_TIPOS = [
  { id: "contrato", label: "Contrato" },
  { id: "cedula", label: "Cédula" },
  { id: "amonestacion_acta", label: "Amonestación / acta" },
  { id: "recibo_firmado", label: "Recibo firmado" },
  { id: "otro", label: "Otro" },
] as const;

export type EmpleadoDocTipo = (typeof EMPLEADO_DOC_TIPOS)[number]["id"];

export const NOMINA_TIPOS_PERIODO = [
  { id: "quincena_1", label: "1ra quincena" },
  { id: "quincena_2", label: "2da quincena" },
  { id: "mes", label: "Mes completo" },
] as const;

export type NominaTipoPeriodo = (typeof NOMINA_TIPOS_PERIODO)[number]["id"];
export type NominaEstado = "borrador" | "cerrada";
export type NominaAlcance = "empleado" | "tienda" | "todos";

export type TiendaResumen = {
  id: string;
  clave: string;
  nombre: string;
  activa: boolean;
};

export type EmpleadoPrueba = {
  diasTrabajados: number;
  diasRestantes: number;
  nivel: SemaforoPrueba;
  etiqueta: string;
};

export type Empleado = {
  id: string;
  nombreCompleto: string;
  cedula: string | null;
  telefono: string | null;
  correo: string | null;
  direccion: string | null;
  cargo: string | null;
  tiendaId: string | null;
  tiendaNombre: string | null;
  fechaIngreso: string;
  salarioBaseMensual: number;
  frecuenciaPago: FrecuenciaPago;
  banco: string | null;
  numeroCuenta: string | null;
  estatus: EmpleadoEstatus;
  notasInternas: string | null;
  fechaDesvinculacion: string | null;
  creadoEn: string;
  actualizadoEn: string;
  prueba: EmpleadoPrueba;
};

export type EmpleadoDocumento = {
  id: string;
  empleadoId: string;
  empleadoNombre?: string;
  tipo: EmpleadoDocTipo;
  nota: string | null;
  fecha: string;
  filename: string;
  mime: string;
  tieneArchivo: boolean;
};

export type NominaLinea = {
  id: string;
  nominaId: string;
  empleadoId: string;
  nombreCompleto: string;
  cedula: string | null;
  cargo: string | null;
  fechaIngreso: string | null;
  frecuenciaPago: FrecuenciaPago;
  salarioBasePeriodo: number;
  horasExtras: number;
  feriados: number;
  bonos: number;
  otrosIngresos: number;
  totalIngresos: number;
  afpEmpleado: number;
  sfsEmpleado: number;
  isr: number;
  adelantos: number;
  prestamos: number;
  otrosDescuentos: number;
  totalDeducciones: number;
  neto: number;
  afpPatronal: number;
  sfsPatronal: number;
  srlPatronal: number;
  infotepPatronal: number;
  totalAportesPatronales: number;
  costoEmpresa: number;
};

export type Nomina = {
  id: string;
  tipoPeriodo: NominaTipoPeriodo;
  fechaInicio: string;
  fechaFin: string;
  fechaPago: string | null;
  alcance: NominaAlcance;
  empleadoId: string | null;
  tiendaId: string | null;
  estado: NominaEstado;
  empresaRazonSocial: string;
  empresaRnc: string;
  tasasSnapshot: PayrollConfig;
  creadoEn: string;
  cerradoEn: string | null;
  lineas: NominaLinea[];
};

export type NominaResumenEmpleado = {
  id: string;
  tipoPeriodo: NominaTipoPeriodo;
  fechaInicio: string;
  fechaFin: string;
  fechaPago: string | null;
  estado: NominaEstado;
  neto: number;
};

function inList<T extends string>(value: unknown, ids: readonly { id: T }[]): T | null {
  if (typeof value !== "string") {
    return null;
  }
  return ids.some((item) => item.id === value) ? (value as T) : null;
}

export function parseEstatus(value: unknown): EmpleadoEstatus | null {
  return inList(value, EMPLEADO_ESTADOS);
}

export function parseFrecuenciaPago(value: unknown): FrecuenciaPago | null {
  return inList(value, FRECUENCIAS_PAGO);
}

export function parseDocTipo(value: unknown): EmpleadoDocTipo | null {
  return inList(value, EMPLEADO_DOC_TIPOS);
}

export function parseTipoPeriodo(value: unknown): NominaTipoPeriodo | null {
  return inList(value, NOMINA_TIPOS_PERIODO);
}

export function parseAlcance(value: unknown): NominaAlcance | null {
  if (value === "empleado" || value === "tienda" || value === "todos") {
    return value;
  }
  return null;
}

export function labelOfList<T extends { id: string; label: string }>(list: readonly T[], id: string): string {
  return list.find((item) => item.id === id)?.label ?? id;
}

export function textOrNull(value: unknown, max = 240): string | null {
  if (value == null) {
    return null;
  }
  if (typeof value !== "string") {
    throw new RrhhError("El texto tiene que ir como texto");
  }
  const text = value.trim().slice(0, max);
  return text || null;
}

export function requireText(value: unknown, label: string, max = 180): string {
  const text = textOrNull(value, max);
  if (!text) {
    throw new RrhhError(`${label} es obligatorio`);
  }
  return text;
}

export function requireDay(value: unknown, label: string): string {
  const key = typeof value === "string" ? calendarDayKey(value) : "";
  if (!isDayKey(key)) {
    throw new RrhhError(`${label} no es una fecha válida`);
  }
  return key;
}

export function optionalDay(value: unknown): string | null {
  if (value == null || value === "") {
    return null;
  }
  return requireDay(value, "La fecha");
}

export function requireMoney(value: unknown, label: string): number {
  const amount = toMoney(value);
  if (!(amount >= 0) || !Number.isFinite(amount)) {
    throw new RrhhError(`${label} no es un monto válido`);
  }
  return amount;
}

export function optionalUuid(value: unknown): string | null {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value !== "string" || !isUuid(value)) {
    throw new RrhhError("El identificador no es válido");
  }
  return value;
}

export function requireUuid(value: unknown, label = "El identificador"): string {
  const id = optionalUuid(value);
  if (!id) {
    throw new RrhhError(`${label} no es válido`, 400);
  }
  return id;
}

export function pruebaDe(fechaIngreso: string, hoy = todayDayKey()): EmpleadoPrueba {
  const dias = diasTrabajados(fechaIngreso, hoy);
  const semaforo = semaforoPrueba(dias);
  return {
    diasTrabajados: dias,
    diasRestantes: semaforo.diasRestantes,
    nivel: semaforo.nivel,
    etiqueta: semaforo.etiqueta,
  };
}

export function liquidacionDe(empleado: Pick<Empleado, "salarioBaseMensual" | "fechaIngreso">, config: PayrollConfig, hoy = todayDayKey()): LiquidacionEstimada {
  return calcularLiquidacion({
    salarioMensual: empleado.salarioBaseMensual,
    fechaIngreso: empleado.fechaIngreso,
    hoy,
    config,
  });
}

export function nominaDesdeEmpleado(
  empleado: Pick<Empleado, "salarioBaseMensual" | "frecuenciaPago">,
  config: PayrollConfig,
  extras?: Parameters<typeof calcularNominaLinea>[0]["ingresos"] & Parameters<typeof calcularNominaLinea>[0]["otras"]
): NominaCalculo {
  return calcularNominaLinea({
    salarioMensual: empleado.salarioBaseMensual,
    frecuencia: empleado.frecuenciaPago,
    ingresos: extras,
    otras: extras,
    config,
  });
}

export const SEMAFORO_COLORES: Record<SemaforoPrueba, { bg: string; fg: string }> = {
  verde: { bg: "#DCFCE7", fg: "#166534" },
  amarillo: { bg: "#FEF3C7", fg: "#92400E" },
  rojo: { bg: "#FEE2E2", fg: "#991B1B" },
  prestaciones: { bg: "#E0E7FF", fg: "#3730A3" },
};
