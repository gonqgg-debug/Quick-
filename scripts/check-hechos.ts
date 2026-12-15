import { AGENT_EVENT_TYPES } from "../lib/agent-events";
import { FichaError } from "../lib/fichas-shared";
import {
  AmbiguoError,
  HECHOS_AGENT_ENDPOINTS,
  HECHOS_TIPOS,
  fraseAlias,
  fraseConteo,
  fraseFusion,
  fraseLigue,
  frasePregunta,
  fraseRecepcion,
  leerConsultaContexto,
  recortarHecho,
} from "../lib/hechos-shared";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const params = (query: string) => new URLSearchParams(query);

const porProducto = leerConsultaContexto(params("producto=CC-1"));
assert(porProducto.producto === "CC-1" && porProducto.proveedor == null && porProducto.texto == null, "acepta producto");

const porLinea = leerConsultaContexto(params("proveedor=11111111-1111-4111-8111-111111111111&texto=coca%201L"));
assert(porLinea.proveedor?.endsWith("1111") && porLinea.texto === "coca 1L" && porLinea.producto == null, "acepta proveedor y texto");

const combinado = leerConsultaContexto(params("producto=CC-1&proveedor=11111111-1111-4111-8111-111111111111"));
assert(combinado.producto === "CC-1" && combinado.proveedor?.startsWith("11111111"), "producto puede ir con proveedor para el sugerido");

let faltan = false;
try {
  leerConsultaContexto(params(""));
} catch (error) {
  faltan = error instanceof FichaError && error.message.startsWith("Manda ");
}
assert(faltan, "sin producto ni proveedor+texto se rechaza");

let proveedorMalo = false;
try {
  leerConsultaContexto(params("proveedor=rica&texto=coca"));
} catch (error) {
  proveedorMalo = error instanceof FichaError && error.message.startsWith("El ");
}
assert(proveedorMalo, "proveedor tiene que ser uuid");

let soloTexto = false;
try {
  leerConsultaContexto(params("texto=coca"));
} catch (error) {
  soloTexto = error instanceof FichaError;
}
assert(soloTexto, "texto sin proveedor no alcanza");

const ambiguo = new AmbiguoError([
  { id: "a", nombre: "Coca 1L", codigoOdoo: "CC1" },
  { id: "b", nombre: "Coca 1000ml", codigoOdoo: "CC2" },
]);
assert(ambiguo.status === 409 && ambiguo.candidatos.length === 2, "clave ambigua responde 409 con candidatos");

assert(fraseAlias("coca cola 1l").includes("coca cola 1l"), "el alias cita la descripción");
assert(fraseLigue(3, "Coca 1L").includes("línea 3"), "el ligue cita el número de línea");
assert(frasePregunta("¿Cuál es?", "Confirmado por Ana en UI").includes("Confirmado por Ana"), "la pregunta guarda la respuesta");
assert(fraseConteo(12, -2).includes("diferencia -2"), "el conteo guarda la diferencia");
assert(fraseRecepcion(24).includes("24"), "la recepción guarda las unidades");
assert(fraseFusion(["id-1", "id-2"]).includes("id-1") && fraseFusion(["id-1"]).includes("alias"), "la fusión nombra los ids y los alias de Odoo");
assert(recortarHecho("a".repeat(20), 10).endsWith("…") && recortarHecho("a".repeat(20), 10).length === 10, "recorta con elipsis");
assert(fraseAlias("x".repeat(800)).length <= 500, "las frases caben en la columna");

assert(HECHOS_TIPOS.join(",") === "alias,ligue,pregunta,conteo,recepcion,fusion", "los seis tipos de hecho");
assert(
  (AGENT_EVENT_TYPES as readonly string[]).includes("conteo.cerrado") && (AGENT_EVENT_TYPES as readonly string[]).includes("recepcion.confirmada"),
  "el webhook avisa el conteo y la recepción"
);

for (const endpoint of HECHOS_AGENT_ENDPOINTS) {
  assert(endpoint.describe.length > 40, `${endpoint.method} ${endpoint.path} tiene que estar documentado`);
  assert(/no mueve stock/i.test(endpoint.describe), `${endpoint.path} tiene que decir que no mueve stock`);
  assert(/no aprueba pedidos/i.test(endpoint.describe), `${endpoint.path} tiene que decir que no aprueba pedidos`);
  assert(/fotos internas/i.test(endpoint.describe), `${endpoint.path} incluye las fotos internas`);
}

console.log("hechos ok");
