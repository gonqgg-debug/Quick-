import { readFileSync } from "node:fs";
import {
  calcularLiquidacion,
  calcularNominaLinea,
  DIAS_PERIODO_PRUEBA,
  diasTrabajados,
  isrMensual,
  PAYROLL_CONFIG_DOC,
  roundMoney,
  salarioBaseDelPeriodo,
  semaforoPrueba,
} from "../lib/payroll-config";
import { cuotaMensualEq, vencimientoDe } from "../lib/legal-shared";
import { LEGAL_AGENT_ENDPOINTS, RRHH_AGENT_ENDPOINTS } from "../lib/rrhh-agent-shared";
import { pruebaDe } from "../lib/rrhh-shared";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const sql = readFileSync("supabase/migrations/20261217010000_rrhh_legal.sql", "utf8");
for (const table of [
  "rrhh_empleados",
  "rrhh_empleado_documentos",
  "rrhh_nominas",
  "rrhh_nomina_lineas",
  "rrhh_nomina_parametros",
  "legal_documentos",
  "legal_prestamos",
  "legal_prestamo_pagos",
]) {
  assert(sql.includes(`create table if not exists public.${table}`), `migración crea ${table}`);
}
assert(sql.includes("revoke all on table public.rrhh_empleados"), "RRHH no es público");
assert(PAYROLL_CONFIG_DOC.includes("lib/payroll-config.ts"), "el README apunta al módulo de tasas");

assert(diasTrabajados("2026-01-01", "2026-01-01") === 1, "el día de ingreso cuenta como día 1");
assert(diasTrabajados("2026-01-01", "2026-03-31") === 90, "90 días de calendario hasta el mes 3");

const verde = semaforoPrueba(10);
assert(verde.nivel === "verde" && verde.diasRestantes === 80, "verde bajo 60 días");
const amarillo = semaforoPrueba(60);
assert(amarillo.nivel === "amarillo", "amarillo desde el día 60");
const rojo = semaforoPrueba(75);
assert(rojo.nivel === "rojo" && /Evaluar/.test(rojo.etiqueta), "rojo pide evaluar antes del mes 3");
const listo = semaforoPrueba(DIAS_PERIODO_PRUEBA);
assert(listo.nivel === "prestaciones" && listo.etiqueta === "Con prestaciones legales", "día 90 con prestaciones");
assert(pruebaDe("2026-01-01", "2026-01-15").diasTrabajados === 15, "pruebaDe usa días inclusivos");

assert(salarioBaseDelPeriodo(40_000, "quincenal") === 20_000, "quincena = mitad del mensual");
assert(salarioBaseDelPeriodo(40_000, "mensual") === 40_000, "mes = salario completo");

const linea = calcularNominaLinea({ salarioMensual: 40_000, frecuencia: "quincenal" });
assert(linea.ingresos.salarioBasePeriodo === 20_000, "base del período");
assert(linea.afpEmpleado > 0 && linea.sfsEmpleado > 0, "TSS empleado");
assert(linea.afpPatronal > linea.afpEmpleado, "AFP patronal es mayor");
assert(linea.infotepPatronal === 200, "INFOTEP 1% sobre ingresos del período");
assert(linea.neto === roundMoney(linea.totalIngresos - linea.totalDeduccionesEmpleado), "neto = ingresos - deducciones");
assert(linea.costoEmpresa === roundMoney(linea.totalIngresos + linea.totalAportesPatronales), "costo empresa incluye patrono");

const conExtras = calcularNominaLinea({
  salarioMensual: 40_000,
  frecuencia: "quincenal",
  ingresos: { horasExtras: 2_000 },
  otras: { adelantos: 500 },
});
assert(conExtras.totalIngresos === 22_000, "extras suman al bruto");
assert(conExtras.otras.adelantos === 500, "adelanto descuenta");
assert(conExtras.neto < linea.neto + 2_000, "adelanto baja el neto");

const isrCero = isrMensual(20_000);
assert(isrCero === 0, "ISR en tramo exento");
const isrAlto = isrMensual(80_000);
assert(isrAlto > 0, "ISR en tramo gravado");

const nuevo = calcularLiquidacion({ salarioMensual: 40_000, fechaIngreso: "2026-11-01", hoy: "2026-12-01" });
assert(nuevo.preaviso === 0 && nuevo.cesantia === 0, "en prueba no hay preaviso ni cesantía");
assert(nuevo.esEstimado, "la liquidación se marca como estimado");

const veterano = calcularLiquidacion({ salarioMensual: 40_000, fechaIngreso: "2024-01-01", hoy: "2026-01-01" });
assert(veterano.preavisoDias === 28, "más de un año: 28 días de preaviso");
assert(veterano.cesantia > 0 && veterano.regalia > 0, "cesantía y regalía del veterano");
assert(veterano.total === roundMoney(veterano.preaviso + veterano.cesantia + veterano.vacaciones + veterano.regalia), "total liquidación");

const vence = vencimientoDe("2026-12-31", "2026-12-16");
assert(vence.nivel === "15" && vence.dias === 15, "alerta a 15 días");
const vencido = vencimientoDe("2026-12-01", "2026-12-16");
assert(vencido.nivel === "vencido", "documento vencido");
assert(cuotaMensualEq(10_000, "quincenal") === 20_000, "cuota quincenal × 2 al mes");
assert(cuotaMensualEq(5_000, "mensual") === 5_000, "cuota mensual igual");

assert(RRHH_AGENT_ENDPOINTS.length >= 10, "la API de agentes cubre RRHH y nómina");
assert(LEGAL_AGENT_ENDPOINTS.length >= 8, "la API de agentes cubre la bóveda legal y los préstamos");

console.log("check-rrhh ok");
