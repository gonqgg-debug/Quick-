/**
 * Parámetros y fórmulas de nómina / prestaciones (República Dominicana).
 *
 * ESTE ES EL MÓDULO ÚNICO DE CONSTANTES. Mañana los contadores ajustan
 * porcentajes, topes, tramos de ISR y tablas de preaviso/cesantía aquí
 * (o en Administración → RRHH → Parámetros de nómina, que pisa estos
 * defaults sin tocar código).
 *
 * No recalcular recibos cerrados con estas cifras: cada nómina guarda
 * un snapshot inmutable de las tasas usadas en el período.
 *
 * Fuentes de referencia (verificar con TSS / DGII / Código de Trabajo
 * vigente antes de pagar):
 * - TSS: AFP, SFS, SRL, INFOTEP
 * - DGII: ISR art. 296 (tramos anuales)
 * - Código de Trabajo RD: período de prueba 3 meses; preaviso art. 76;
 *   cesantía art. 80; vacaciones art. 177; regalía pascual art. 219
 *
 * Los valores de abajo son un punto de partida razonable 2025 y NO
 * sustituyen el dictamen del contador.
 */

export const PAYROLL_CONFIG_DOC =
  "lib/payroll-config.ts (defaults) y tabla rrhh_nomina_parametros (overrides en admin)";

/** Días de calendario del período de prueba (Código de Trabajo, 3 meses). */
export const DIAS_PERIODO_PRUEBA = 90;
export const PRUEBA_AMARILLO_DESDE = 60;
export const PRUEBA_ROJO_DESDE = 75;

export type FrecuenciaPago = "quincenal" | "mensual";
export type SemaforoPrueba = "verde" | "amarillo" | "rojo" | "prestaciones";

export type IsrTramoAnual = {
  /** Tope anual del tramo en DOP. `null` = último tramo, sin techo. */
  hasta: number | null;
  /** Impuesto fijo del tramo (sobre el piso). */
  fijo: number;
  /** Tasa sobre el excedente del piso del tramo (0.15 = 15%). */
  tasa: number;
};

export type TramoAntiguedad = {
  /** Inclusive. 0.25 = 3 meses. */
  desdeAnios: number;
  /** Exclusive. `null` = sin techo. */
  hastaAnios: number | null;
  dias: number;
  /** Si true, `dias` es por año de servicio (cesantía 1–5 y 5+). */
  porAnio?: boolean;
};

export type PayrollConfig = {
  empresaRazonSocial: string;
  empresaRnc: string;
  /** Días de salario que equivalen a un mes para prestaciones. Contadores: 23.83 vs 30. */
  diasSalarioMes: number;
  /** Vacaciones: días hábiles tras 1 año (art. 177). */
  vacacionesDiasAnio: number;
  /** Vacaciones tras 5 años. */
  vacacionesDiasCincoAnios: number;
  /** Mínimo de meses para vacaciones proporcionales al salir. */
  vacacionesMinimoMeses: number;
  afpEmpleado: number;
  sfsEmpleado: number;
  afpPatronal: number;
  sfsPatronal: number;
  /** Riesgos laborales. Varía por clase de riesgo; comercio suele ~1.0–1.2%. */
  srlPatronal: number;
  infotepPatronal: number;
  /**
   * Tope salarial cotizable mensual de respaldo (DOP). 0 = sin tope.
   * Se usa solo si falta topeSfsMensual, topeAfpMensual o topeSrlMensual.
   */
  topeCotizableMensual: number;
  /** Tope cotizable mensual SFS (DOP). 0 = sin tope. */
  topeSfsMensual: number;
  /** Tope cotizable mensual AFP (DOP). 0 = sin tope. */
  topeAfpMensual: number;
  /** Tope cotizable mensual SRL (DOP). 0 = sin tope. */
  topeSrlMensual: number;
  isrTramosAnuales: IsrTramoAnual[];
  preaviso: TramoAntiguedad[];
  cesantia: TramoAntiguedad[];
};

export const PAYROLL_DEFAULTS: PayrollConfig = {
  empresaRazonSocial: "Quick! Mini Market",
  empresaRnc: "",
  diasSalarioMes: 23.83,
  vacacionesDiasAnio: 14,
  vacacionesDiasCincoAnios: 18,
  vacacionesMinimoMeses: 5,
  // Empleado TSS
  afpEmpleado: 0.0287,
  sfsEmpleado: 0.0304,
  // Patrono TSS
  afpPatronal: 0.071,
  sfsPatronal: 0.0709,
  srlPatronal: 0.012,
  infotepPatronal: 0.01,
  // Placeholder: 10 salarios mínimos aprox. Poner los topes TSS oficiales.
  topeCotizableMensual: 234_870,
  topeSfsMensual: 234_870,
  topeAfpMensual: 234_870,
  topeSrlMensual: 234_870,
  /**
   * Tramos ISR anuales DGII (escala publicada 2025). El cálculo mensual
   * anualiza el gravable × 12, aplica la tabla y divide entre 12.
   */
  isrTramosAnuales: [
    { hasta: 416_220, fijo: 0, tasa: 0 },
    { hasta: 624_329, fijo: 0, tasa: 0.15 },
    { hasta: 867_123, fijo: 31_216.35, tasa: 0.2 },
    { hasta: null, fijo: 79_775.15, tasa: 0.25 },
  ],
  // Art. 76 — no aplica bajo 3 meses (período de prueba).
  preaviso: [
    { desdeAnios: 0.25, hastaAnios: 0.5, dias: 7 },
    { desdeAnios: 0.5, hastaAnios: 1, dias: 14 },
    { desdeAnios: 1, hastaAnios: null, dias: 28 },
  ],
  // Art. 80
  cesantia: [
    { desdeAnios: 0.25, hastaAnios: 0.5, dias: 6 },
    { desdeAnios: 0.5, hastaAnios: 1, dias: 13 },
    { desdeAnios: 1, hastaAnios: 5, dias: 21, porAnio: true },
    { desdeAnios: 5, hastaAnios: null, dias: 23, porAnio: true },
  ],
};

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function asRate(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n >= 0 ? n : fallback;
}

function topeEspecifico(value: unknown, respaldo: unknown, fallback: number): number {
  if (value == null || value === "") {
    return asRate(respaldo, fallback);
  }
  return asRate(value, asRate(respaldo, fallback));
}

export function topeMensualDe(config: PayrollConfig, clave: "sfs" | "afp" | "srl"): number {
  const valor = clave === "sfs" ? config.topeSfsMensual : clave === "afp" ? config.topeAfpMensual : config.topeSrlMensual;
  return Number.isFinite(valor) && valor >= 0 ? valor : config.topeCotizableMensual;
}

function asPositive(value: unknown, fallback: number): number {
  const n = typeof value === "number" ? value : Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

function asTramosIsr(value: unknown, fallback: IsrTramoAnual[]): IsrTramoAnual[] {
  if (!Array.isArray(value) || value.length === 0) {
    return fallback;
  }
  const tramos: IsrTramoAnual[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const raw = item as { hasta?: unknown; fijo?: unknown; tasa?: unknown };
    const hasta = raw.hasta == null ? null : Number(raw.hasta);
    const fijo = Number(raw.fijo);
    const tasa = Number(raw.tasa);
    if (hasta !== null && !Number.isFinite(hasta)) {
      continue;
    }
    if (!Number.isFinite(fijo) || !Number.isFinite(tasa) || tasa < 0) {
      continue;
    }
    tramos.push({ hasta, fijo, tasa });
  }
  return tramos.length ? tramos : fallback;
}

function asTramosAntiguedad(value: unknown, fallback: TramoAntiguedad[]): TramoAntiguedad[] {
  if (!Array.isArray(value) || value.length === 0) {
    return fallback;
  }
  const tramos: TramoAntiguedad[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const raw = item as { desdeAnios?: unknown; hastaAnios?: unknown; dias?: unknown; porAnio?: unknown };
    const desdeAnios = Number(raw.desdeAnios);
    const hastaAnios = raw.hastaAnios == null ? null : Number(raw.hastaAnios);
    const dias = Number(raw.dias);
    if (!Number.isFinite(desdeAnios) || !Number.isFinite(dias) || dias < 0) {
      continue;
    }
    if (hastaAnios !== null && !Number.isFinite(hastaAnios)) {
      continue;
    }
    tramos.push({ desdeAnios, hastaAnios, dias, porAnio: Boolean(raw.porAnio) });
  }
  return tramos.length ? tramos : fallback;
}

export function mergePayrollConfig(overlay: Partial<PayrollConfig> | null | undefined): PayrollConfig {
  const src = overlay ?? {};
  return {
    empresaRazonSocial:
      typeof src.empresaRazonSocial === "string" && src.empresaRazonSocial.trim()
        ? src.empresaRazonSocial.trim()
        : PAYROLL_DEFAULTS.empresaRazonSocial,
    empresaRnc: typeof src.empresaRnc === "string" ? src.empresaRnc.trim() : PAYROLL_DEFAULTS.empresaRnc,
    diasSalarioMes: asPositive(src.diasSalarioMes, PAYROLL_DEFAULTS.diasSalarioMes),
    vacacionesDiasAnio: asPositive(src.vacacionesDiasAnio, PAYROLL_DEFAULTS.vacacionesDiasAnio),
    vacacionesDiasCincoAnios: asPositive(src.vacacionesDiasCincoAnios, PAYROLL_DEFAULTS.vacacionesDiasCincoAnios),
    vacacionesMinimoMeses: asPositive(src.vacacionesMinimoMeses, PAYROLL_DEFAULTS.vacacionesMinimoMeses),
    afpEmpleado: asRate(src.afpEmpleado, PAYROLL_DEFAULTS.afpEmpleado),
    sfsEmpleado: asRate(src.sfsEmpleado, PAYROLL_DEFAULTS.sfsEmpleado),
    afpPatronal: asRate(src.afpPatronal, PAYROLL_DEFAULTS.afpPatronal),
    sfsPatronal: asRate(src.sfsPatronal, PAYROLL_DEFAULTS.sfsPatronal),
    srlPatronal: asRate(src.srlPatronal, PAYROLL_DEFAULTS.srlPatronal),
    infotepPatronal: asRate(src.infotepPatronal, PAYROLL_DEFAULTS.infotepPatronal),
    topeCotizableMensual: asRate(src.topeCotizableMensual, PAYROLL_DEFAULTS.topeCotizableMensual),
    topeSfsMensual: topeEspecifico(src.topeSfsMensual, src.topeCotizableMensual, PAYROLL_DEFAULTS.topeSfsMensual),
    topeAfpMensual: topeEspecifico(src.topeAfpMensual, src.topeCotizableMensual, PAYROLL_DEFAULTS.topeAfpMensual),
    topeSrlMensual: topeEspecifico(src.topeSrlMensual, src.topeCotizableMensual, PAYROLL_DEFAULTS.topeSrlMensual),
    isrTramosAnuales: asTramosIsr(src.isrTramosAnuales, PAYROLL_DEFAULTS.isrTramosAnuales),
    preaviso: asTramosAntiguedad(src.preaviso, PAYROLL_DEFAULTS.preaviso),
    cesantia: asTramosAntiguedad(src.cesantia, PAYROLL_DEFAULTS.cesantia),
  };
}

export function fraccionDePeriodo(frecuencia: FrecuenciaPago): number {
  return frecuencia === "quincenal" ? 0.5 : 1;
}

export function salarioBaseDelPeriodo(salarioMensual: number, frecuencia: FrecuenciaPago): number {
  return roundMoney(Math.max(0, salarioMensual) * fraccionDePeriodo(frecuencia));
}

export function diasTrabajados(fechaIngreso: string, hoy: string): number {
  const from = Date.parse(`${fechaIngreso}T00:00:00Z`);
  const to = Date.parse(`${hoy}T00:00:00Z`);
  if (!Number.isFinite(from) || !Number.isFinite(to) || to < from) {
    return 0;
  }
  return Math.floor((to - from) / 86_400_000) + 1;
}

export function antiguedadAnios(fechaIngreso: string, hoy: string): number {
  return diasTrabajados(fechaIngreso, hoy) / 365;
}

export function semaforoPrueba(dias: number): { nivel: SemaforoPrueba; etiqueta: string; diasRestantes: number } {
  const diasRestantes = Math.max(0, DIAS_PERIODO_PRUEBA - dias);
  if (dias >= DIAS_PERIODO_PRUEBA) {
    return { nivel: "prestaciones", etiqueta: "Con prestaciones legales", diasRestantes: 0 };
  }
  if (dias >= PRUEBA_ROJO_DESDE) {
    return { nivel: "rojo", etiqueta: "Evaluar antes del mes 3", diasRestantes };
  }
  if (dias >= PRUEBA_AMARILLO_DESDE) {
    return { nivel: "amarillo", etiqueta: "Período de prueba", diasRestantes };
  }
  return { nivel: "verde", etiqueta: "Período de prueba", diasRestantes };
}

function diasSegunTramo(anios: number, tramos: TramoAntiguedad[]): number {
  const tramo = tramos.find((item) => anios >= item.desdeAnios && (item.hastaAnios == null || anios < item.hastaAnios));
  if (!tramo) {
    return 0;
  }
  if (tramo.porAnio) {
    return roundMoney(tramo.dias * anios);
  }
  return tramo.dias;
}

export function isrAnual(ingresoAnual: number, config: PayrollConfig = PAYROLL_DEFAULTS): number {
  const gravable = Math.max(0, ingresoAnual);
  const tramos = [...config.isrTramosAnuales].sort((a, b) => {
    if (a.hasta == null) {
      return 1;
    }
    if (b.hasta == null) {
      return -1;
    }
    return a.hasta - b.hasta;
  });
  let piso = 0;
  for (const tramo of tramos) {
    const techo = tramo.hasta;
    if (techo == null || gravable <= techo) {
      return roundMoney(tramo.fijo + Math.max(0, gravable - piso) * tramo.tasa);
    }
    piso = techo;
  }
  return 0;
}

export function isrMensual(gravableMensual: number, config: PayrollConfig = PAYROLL_DEFAULTS): number {
  return roundMoney(isrAnual(gravableMensual * 12, config) / 12);
}

export function baseCotizable(
  ingresosPeriodo: number,
  fraccion: number,
  config: PayrollConfig,
  topeMensual = config.topeCotizableMensual
): number {
  const bruto = Math.max(0, ingresosPeriodo);
  if (!(topeMensual > 0)) {
    return roundMoney(bruto);
  }
  return roundMoney(Math.min(bruto, topeMensual * fraccion));
}

export type NominaIngresos = {
  salarioBasePeriodo: number;
  horasExtras: number;
  feriados: number;
  bonos: number;
  otrosIngresos: number;
};

export type NominaOtrasDeducciones = {
  adelantos: number;
  prestamos: number;
  otrosDescuentos: number;
};

export type NominaCalculo = {
  ingresos: NominaIngresos;
  totalIngresos: number;
  afpEmpleado: number;
  sfsEmpleado: number;
  isr: number;
  otras: NominaOtrasDeducciones;
  totalDeduccionesEmpleado: number;
  neto: number;
  afpPatronal: number;
  sfsPatronal: number;
  srlPatronal: number;
  infotepPatronal: number;
  totalAportesPatronales: number;
  costoEmpresa: number;
  baseCotizable: number;
  baseAfp: number;
  baseSfs: number;
  baseSrl: number;
  gravableMensual: number;
};

function moneyField(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  return roundMoney(Number.isFinite(n) && n > 0 ? n : 0);
}

export function totalIngresosDe(ingresos: NominaIngresos): number {
  return roundMoney(
    ingresos.salarioBasePeriodo + ingresos.horasExtras + ingresos.feriados + ingresos.bonos + ingresos.otrosIngresos
  );
}

export function calcularNominaLinea(input: {
  salarioMensual: number;
  frecuencia: FrecuenciaPago;
  ingresos?: Partial<NominaIngresos>;
  otras?: Partial<NominaOtrasDeducciones>;
  config?: PayrollConfig;
}): NominaCalculo {
  const config = input.config ?? PAYROLL_DEFAULTS;
  const fraccion = fraccionDePeriodo(input.frecuencia);
  const ingresos: NominaIngresos = {
    salarioBasePeriodo:
      input.ingresos?.salarioBasePeriodo != null
        ? moneyField(input.ingresos.salarioBasePeriodo)
        : salarioBaseDelPeriodo(input.salarioMensual, input.frecuencia),
    horasExtras: moneyField(input.ingresos?.horasExtras),
    feriados: moneyField(input.ingresos?.feriados),
    bonos: moneyField(input.ingresos?.bonos),
    otrosIngresos: moneyField(input.ingresos?.otrosIngresos),
  };
  const totalIngresos = totalIngresosDe(ingresos);
  const baseAfp = baseCotizable(totalIngresos, fraccion, config, topeMensualDe(config, "afp"));
  const baseSfs = baseCotizable(totalIngresos, fraccion, config, topeMensualDe(config, "sfs"));
  const baseSrl = baseCotizable(totalIngresos, fraccion, config, topeMensualDe(config, "srl"));
  const afpEmpleado = roundMoney(baseAfp * config.afpEmpleado);
  const sfsEmpleado = roundMoney(baseSfs * config.sfsEmpleado);
  const tssEmpleado = roundMoney(afpEmpleado + sfsEmpleado);
  const ingresosMensualesEq = fraccion > 0 ? totalIngresos / fraccion : totalIngresos;
  const tssMensualEq = fraccion > 0 ? tssEmpleado / fraccion : tssEmpleado;
  const gravableMensual = roundMoney(Math.max(0, ingresosMensualesEq - tssMensualEq));
  const isr = roundMoney(isrMensual(gravableMensual, config) * fraccion);
  const otras: NominaOtrasDeducciones = {
    adelantos: moneyField(input.otras?.adelantos),
    prestamos: moneyField(input.otras?.prestamos),
    otrosDescuentos: moneyField(input.otras?.otrosDescuentos),
  };
  const totalDeduccionesEmpleado = roundMoney(
    afpEmpleado + sfsEmpleado + isr + otras.adelantos + otras.prestamos + otras.otrosDescuentos
  );
  const afpPatronal = roundMoney(baseAfp * config.afpPatronal);
  const sfsPatronal = roundMoney(baseSfs * config.sfsPatronal);
  const srlPatronal = roundMoney(baseSrl * config.srlPatronal);
  const infotepPatronal = roundMoney(totalIngresos * config.infotepPatronal);
  const totalAportesPatronales = roundMoney(afpPatronal + sfsPatronal + srlPatronal + infotepPatronal);
  const neto = roundMoney(totalIngresos - totalDeduccionesEmpleado);
  return {
    ingresos,
    totalIngresos,
    afpEmpleado,
    sfsEmpleado,
    isr,
    otras,
    totalDeduccionesEmpleado,
    neto,
    afpPatronal,
    sfsPatronal,
    srlPatronal,
    infotepPatronal,
    totalAportesPatronales,
    costoEmpresa: roundMoney(totalIngresos + totalAportesPatronales),
    baseCotizable: baseAfp,
    baseAfp,
    baseSfs,
    baseSrl,
    gravableMensual,
  };
}

export function recalcNominaConMontos(input: {
  ingresos: NominaIngresos;
  otras: NominaOtrasDeducciones;
  afpEmpleado: number;
  sfsEmpleado: number;
  isr: number;
  afpPatronal: number;
  sfsPatronal: number;
  srlPatronal: number;
  infotepPatronal: number;
}): Pick<
  NominaCalculo,
  | "totalIngresos"
  | "totalDeduccionesEmpleado"
  | "neto"
  | "totalAportesPatronales"
  | "costoEmpresa"
> {
  const totalIngresos = totalIngresosDe(input.ingresos);
  const totalDeduccionesEmpleado = roundMoney(
    moneyField(input.afpEmpleado) +
      moneyField(input.sfsEmpleado) +
      moneyField(input.isr) +
      moneyField(input.otras.adelantos) +
      moneyField(input.otras.prestamos) +
      moneyField(input.otras.otrosDescuentos)
  );
  const totalAportesPatronales = roundMoney(
    moneyField(input.afpPatronal) +
      moneyField(input.sfsPatronal) +
      moneyField(input.srlPatronal) +
      moneyField(input.infotepPatronal)
  );
  return {
    totalIngresos,
    totalDeduccionesEmpleado,
    neto: roundMoney(totalIngresos - totalDeduccionesEmpleado),
    totalAportesPatronales,
    costoEmpresa: roundMoney(totalIngresos + totalAportesPatronales),
  };
}

export type LiquidacionEstimada = {
  esEstimado: boolean;
  aviso: string;
  antiguedadAnios: number;
  diasTrabajados: number;
  salarioDiario: number;
  preavisoDias: number;
  preaviso: number;
  cesantiaDias: number;
  cesantia: number;
  vacacionesDias: number;
  vacaciones: number;
  regalia: number;
  /** Preaviso + cesantía + vacaciones + regalía (desahucio / despido sin causa). */
  totalDesahucio: number;
  /** Solo vacaciones + regalía (renuncia o salida antes de 3 meses). */
  totalDerechosAdquiridos: number;
  /** Alias de totalDesahucio, por compatibilidad. */
  total: number;
};

function diasEnAno(hoy: string): number {
  const year = Number(hoy.slice(0, 4));
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  return leap ? 366 : 365;
}

export function calcularLiquidacion(input: {
  salarioMensual: number;
  fechaIngreso: string;
  hoy: string;
  config?: PayrollConfig;
}): LiquidacionEstimada {
  const config = input.config ?? PAYROLL_DEFAULTS;
  const dias = diasTrabajados(input.fechaIngreso, input.hoy);
  const anios = dias / 365;
  const salarioDiario = input.salarioMensual > 0 && config.diasSalarioMes > 0 ? input.salarioMensual / config.diasSalarioMes : 0;
  const preavisoDias = diasSegunTramo(anios, config.preaviso);
  const cesantiaDias = diasSegunTramo(anios, config.cesantia);
  const vacacionesTope = anios >= 5 ? config.vacacionesDiasCincoAnios : config.vacacionesDiasAnio;
  const meses = dias / 30.4167;
  const vacacionesDias =
    meses >= config.vacacionesMinimoMeses ? roundMoney(vacacionesTope * Math.min(1, anios)) : 0;
  const inicioAno = `${input.hoy.slice(0, 4)}-01-01`;
  const desdeRegalía = input.fechaIngreso > inicioAno ? input.fechaIngreso : inicioAno;
  const diasAno = Math.max(0, diasTrabajados(desdeRegalía, input.hoy));
  const regalia = roundMoney(input.salarioMensual * (diasAno / diasEnAno(input.hoy)));
  const preaviso = roundMoney(salarioDiario * preavisoDias);
  const cesantia = roundMoney(salarioDiario * cesantiaDias);
  const vacaciones = roundMoney(salarioDiario * vacacionesDias);
  const totalDesahucio = roundMoney(preaviso + cesantia + vacaciones + regalia);
  const totalDerechosAdquiridos = roundMoney(vacaciones + regalia);
  return {
    esEstimado: true,
    aviso:
      "Estimado referencial con parámetros configurables. No es una liquidación oficial; los contadores ajustan tasas y fórmulas en Parámetros de nómina. Desahucio / despido sin causa suma preaviso, cesantía, vacaciones y regalía. Derechos adquiridos son solo vacaciones y regalía (renuncia o salida antes de 3 meses).",
    antiguedadAnios: roundMoney(anios),
    diasTrabajados: dias,
    salarioDiario: roundMoney(salarioDiario),
    preavisoDias,
    preaviso,
    cesantiaDias,
    cesantia,
    vacacionesDias,
    vacaciones,
    regalia,
    totalDesahucio,
    totalDerechosAdquiridos,
    total: totalDesahucio,
  };
}

export const PAYROLL_CONFIG_FIELDS = [
  "empresaRazonSocial",
  "empresaRnc",
  "diasSalarioMes",
  "vacacionesDiasAnio",
  "vacacionesDiasCincoAnios",
  "vacacionesMinimoMeses",
  "afpEmpleado",
  "sfsEmpleado",
  "afpPatronal",
  "sfsPatronal",
  "srlPatronal",
  "infotepPatronal",
  "topeCotizableMensual",
  "topeSfsMensual",
  "topeAfpMensual",
  "topeSrlMensual",
  "isrTramosAnuales",
  "preaviso",
  "cesantia",
] as const satisfies readonly (keyof PayrollConfig)[];
