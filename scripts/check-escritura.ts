import { ESCRITURA_AGENT_ENDPOINTS } from "../lib/agent-escritura-shared";
import { parseDiasCerrados, parsePesosDia } from "../lib/agent-escritura";
import { exigirAprobacionSensible } from "../lib/agent-sensible";
import { FichaError } from "../lib/fichas-shared";
import { AmbiguoError } from "../lib/hechos-shared";
import { sugerirCantidad } from "../lib/fichas-shared";
import { parseCalendario, leerNotasProveedor, NOTAS_PROVEEDOR_MAX } from "../lib/fichas-shared";
import { parseVentaInput } from "../lib/admin-ventas";
import { cajaTurnoPatchPayload, leerTipoTurnoCaja } from "../lib/admin-caja";
import { yesterdayDayKey, addDaysToDayKey } from "../lib/local-day";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const rutas = [
  ["PATCH", "/api/agent/metas?mes=YYYY-MM"],
  ["GET", "/api/agent/presupuestos?mes=YYYY-MM"],
  ["POST", "/api/agent/presupuestos"],
  ["PATCH", "/api/agent/presupuestos/{id}"],
  ["DELETE", "/api/agent/presupuestos/{id}"],
  ["POST", "/api/agent/caja/turnos"],
  ["PATCH", "/api/agent/caja/turnos/{id}"],
  ["POST", "/api/agent/caja/ledger"],
  ["PATCH", "/api/agent/caja/ledger/{id}"],
  ["DELETE", "/api/agent/caja/ledger/{id}"],
  ["GET", "/api/agent/caja/balances"],
  ["PATCH", "/api/agent/caja/balances"],
  ["PATCH", "/api/agent/banco/{id}"],
  ["DELETE", "/api/agent/banco/{id}"],
  ["DELETE", "/api/agent/compras/{id}"],
  ["POST", "/api/agent/ventas"],
  ["PATCH", "/api/agent/inventario/movimientos/{id}"],
  ["POST", "/api/agent/inventario/conteos/{id}/reabrir"],
  ["PATCH", "/api/agent/inventario/niveles"],
  ["GET", "/api/agent/usuarios"],
  ["POST", "/api/agent/usuarios"],
  ["PATCH", "/api/agent/usuarios/{id}"],
  ["GET", "/api/agent/tiendas"],
  ["POST", "/api/agent/tiendas"],
  ["PATCH", "/api/agent/tiendas/{id}"],
  ["GET", "/api/agent/ajustes"],
  ["PATCH", "/api/agent/ajustes"],
  ["GET", "/api/agent/historial?entidad=&entidadId="],
  ["POST", "/api/agent/historial/{id}/revertir"],
] as const;

for (const [method, path] of rutas) {
  const encontrado = ESCRITURA_AGENT_ENDPOINTS.find((item) => item.method === method && item.path === path);
  assert(encontrado, `${method} ${path} tiene que estar en el índice`);
  assert(encontrado!.describe.length > 20, `${path} tiene que estar documentado`);
}

assert(
  ESCRITURA_AGENT_ENDPOINTS.filter((item) => /Sensible|gonzalo/i.test(item.describe)).length >= 15,
  "las escrituras sensibles avisan gonzalo"
);
assert(
  ESCRITURA_AGENT_ENDPOINTS.some((item) => item.path.includes("/inventario/niveles") && /Directo/i.test(item.describe)),
  "los máximos en bloque son directos"
);
const patchTurno = ESCRITURA_AGENT_ENDPOINTS.find((item) => item.method === "PATCH" && item.path === "/api/agent/caja/turnos/{id}");
assert(patchTurno && /parcial/i.test(patchTurno.describe) && /reportadoEfectivo/i.test(patchTurno.describe) && /USD|tasaUsdDop/i.test(patchTurno.describe), "el PATCH de turnos documenta parcial y USD");
const postTurno = ESCRITURA_AGENT_ENDPOINTS.find((item) => item.method === "POST" && item.path === "/api/agent/caja/turnos");
assert(postTurno && /disashop/i.test(postTurno.describe) && /reportadoEfectivo/i.test(postTurno.describe), "el POST de turnos documenta tipo Disashop y USD");
const soloNotas = cajaTurnoPatchPayload({ notas: "faltó vuelto" });
assert(Object.keys(soloNotas).join(",") === "notas" && soloNotas.notas === "faltó vuelto", "el PATCH de turno no pisa montos omitidos");
assert(leerTipoTurnoCaja({ notas: "Cierre Disashop AM" }, { inferirDeNotas: true }) === "disashop", "notas Disashop infieren tipo disashop");
assert(leerTipoTurnoCaja({ tipo: "pos", notas: "Disashop" }) === "pos", "tipo explícito gana a las notas");

let sinGonzalo = false;
try {
  exigirAprobacionSensible({ motivo: "corregir duplicado" });
} catch (error) {
  sinGonzalo = error instanceof FichaError && error.status === 403 && /gonzalo/i.test(error.message);
}
assert(sinGonzalo, "sin aprobadoPor gonzalo responde 403");

let sinMotivo = false;
try {
  exigirAprobacionSensible({ aprobadoPor: "gonzalo", motivo: "no" });
} catch (error) {
  sinMotivo = error instanceof FichaError && error.status === 403;
}
assert(sinMotivo, "un motivo corto responde 403");

const ok = exigirAprobacionSensible({ aprobadoPor: "Gonzalo", motivo: "cerrar 8-dic" });
assert(ok.aprobadoPor === "gonzalo" && ok.motivo === "cerrar 8-dic", "gonzalo se acepta sin importar mayúsculas");

const pesos = parsePesosDia({ lunes: 10, martes: 10, miercoles: 10, jueves: 15, viernes: 20, sabado: 25, domingo: 10 });
assert(pesos && Math.abs(pesos.lunes - 0.1) < 0.001 && Math.abs(pesos.sabado - 0.25) < 0.001, "pesos en 100 se normalizan a 1");
assert(parseDiasCerrados(["2026-12-08", "2026-12-08"]).join(",") === "2026-12-08", "los días cerrados no se duplican");

const ayer = yesterdayDayKey();
const vieja = addDaysToDayKey(ayer, -3);
const ventaAyer = parseVentaInput({ fecha: ayer, monto: 100 });
assert(!ventaAyer.anteriorAAyer, "hasta ayer es directo");
const ventaVieja = parseVentaInput({ fecha: vieja, monto: 100 });
assert(ventaVieja.anteriorAAyer && ventaVieja.fecha === vieja, "una fecha más vieja es sensible");

const cobertura = sugerirCantidad({ maximo: null, existencia: 0, unidadesPorCaja: 12, ultimoCosto: 10, unidadesVendidas28: 28 });
assert(cobertura.cajas === 1 && cobertura.unidades === 12 && cobertura.velocidadDiaria === 1, "Country Club sin máximo pide 7 días (repro velocidad/cajas)");

const calendario = parseCalendario({ pedidoMinimoMonto: 15000, pedidoMinimoCajas: 8, canalPedido: "whatsapp,visita" });
assert(calendario.pedidoMinimoMonto === 15000 && calendario.pedidoMinimoCajas === 8 && calendario.canalPedido?.includes("visita"), "Bepensa separa monto, cajas y canales");

let notasCortadas = false;
try {
  leerNotasProveedor("n".repeat(NOTAS_PROVEEDOR_MAX + 10));
} catch (error) {
  notasCortadas = error instanceof FichaError && error.status === 400 && /8000/.test(error.message);
}
assert(notasCortadas, "notas de proveedor demasiado largas responden 400 y no 200");

const ambiguo = new AmbiguoError(
  [
    { id: "1", nombre: "BEERS & CO", codigoOdoo: null },
    { id: "2", nombre: "BEERS", codigoOdoo: null },
  ],
  "proveedor"
);
assert(ambiguo.message === "Hay más de un proveedor para esa clave", "el 409 de proveedor no dice producto");

console.log("escritura ok");
