import { AGENT_EVENT_TYPES } from "../lib/agent-events";
import { FichaError } from "../lib/fichas-shared";
import {
  AmbiguoError,
  HECHOS_AGENT_ENDPOINTS,
  HECHOS_TIPOS,
  coincideTextoLinea,
  fraseAlias,
  fraseConteo,
  fraseFusion,
  fraseLigue,
  frasePregunta,
  fraseRecepcion,
  leerConsultaContexto,
  lineaEnPregunta,
  numeroLineaDePregunta,
  recortarHecho,
  TEXTO_MAX,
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
assert(faltan, "sin producto ni proveedor se rechaza");

const soloProveedor = leerConsultaContexto(params("proveedor=BEPENSA"));
assert(soloProveedor.proveedor === "BEPENSA" && soloProveedor.texto == null && soloProveedor.producto == null, "acepta proveedor solo");

const porNombre = leerConsultaContexto(params("proveedor=BEERS&texto=mahou"));
assert(porNombre.proveedor === "BEERS" && porNombre.texto === "mahou", "acepta el nombre del proveedor");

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
assert(ambiguo.status === 409 && ambiguo.candidatos.length === 2 && /producto/.test(ambiguo.message), "clave ambigua de producto responde 409");
const ambiguoProveedor = new AmbiguoError([{ id: "p1", nombre: "Bepensa", codigoOdoo: null }, { id: "p2", nombre: "Bepensa Norte", codigoOdoo: null }], "proveedor");
assert(/proveedor/.test(ambiguoProveedor.message) && ambiguoProveedor.status === 409, "clave ambigua de proveedor dice proveedor");

assert(fraseAlias("coca cola 1l").includes("coca cola 1l"), "el alias cita la descripción");
assert(fraseLigue(3, "Coca 1L").includes("línea 3"), "el ligue cita el número de línea");
assert(frasePregunta("¿Cuál es?", "Confirmado por Ana en UI").includes("Confirmado por Ana"), "la pregunta guarda la respuesta");
assert(fraseConteo(12, -2).includes("diferencia -2"), "el conteo guarda la diferencia");
assert(fraseRecepcion(24).includes("24"), "la recepción guarda las unidades");
assert(fraseFusion(["id-1", "id-2"]).includes("id-1") && fraseFusion(["id-1"]).includes("alias"), "la fusión nombra los ids y los alias de Odoo");
assert(recortarHecho("a".repeat(20), 10).endsWith("…") && recortarHecho("a".repeat(20), 10).length === 10, "recorta con elipsis");
assert(fraseAlias("x".repeat(4000)).length <= TEXTO_MAX && fraseAlias("x".repeat(4000)).includes("…"), "las frases caben y si recortan avisan con …");
assert(recortarHecho("a".repeat(4000), TEXTO_MAX).endsWith("…") && recortarHecho("a".repeat(4000), TEXTO_MAX).length === TEXTO_MAX, "el recorte llega al límite con …");

assert(HECHOS_TIPOS.join(",") === "alias,ligue,pregunta,conteo,recepcion,fusion", "los seis tipos de hecho");
assert(
  (AGENT_EVENT_TYPES as readonly string[]).includes("conteo.cerrado") && (AGENT_EVENT_TYPES as readonly string[]).includes("recepcion.confirmada"),
  "el webhook avisa el conteo y la recepción"
);

assert(lineaEnPregunta("Línea 5: Sprite 2L NRP") === 5, "saca el número de línea del texto");
assert(lineaEnPregunta("linea 12 aceite crisol") === 12, "acepta linea sin acento");
assert(lineaEnPregunta("¿Hay original de la factura?") == null, "sin número de línea no inventa uno");
assert(numeroLineaDePregunta(3, "otra cosa") === 3, "el campo linea_numero gana");
assert(numeroLineaDePregunta(null, "Línea 7: Coca 591") === 7, "si el campo viene null usa el texto");

const clavesSprite = new Set(["fac-1:5"]);
assert(clavesSprite.has(`fac-1:${numeroLineaDePregunta(null, "Línea 5: Sprite 2L")}`), "la pregunta de Sprite queda en su línea");
assert(!clavesSprite.has(`fac-1:${numeroLineaDePregunta(null, "Línea 3: Coca Cola 591")}`), "no cuela la pregunta de otra línea de la misma factura");
assert(numeroLineaDePregunta(null, "¿Hay original?") == null, "una pregunta de la factura entera no entra en el producto");

assert(coincideTextoLinea("Sprite 2L", "Línea 5: Sprite 2L NRP"), "el texto coincide con la pregunta");
assert(coincideTextoLinea("aceite crisol", "ACEITE CRISOL 128 OZ"), "el texto coincide con la descripción de la línea");
assert(!coincideTextoLinea("Sprite 2L", "Coca Cola 591"), "textos de otro producto no coinciden");

for (const endpoint of HECHOS_AGENT_ENDPOINTS) {
  assert(endpoint.describe.length > 40, `${endpoint.method} ${endpoint.path} tiene que estar documentado`);
  assert(/no mueve stock/i.test(endpoint.describe), `${endpoint.path} tiene que decir que no mueve stock`);
  assert(/no aprueba pedidos/i.test(endpoint.describe), `${endpoint.path} tiene que decir que no aprueba pedidos`);
  assert(/fotos internas/i.test(endpoint.describe), `${endpoint.path} incluye las fotos internas`);
  assert(/404/.test(endpoint.describe), `${endpoint.path} documenta el 404 si el proveedor no existe`);
  assert(/preguntas abiertas de esa línea/i.test(endpoint.describe), `${endpoint.path} limita las preguntas a esa línea`);
  assert(/hechos ya decididos de ese producto/i.test(endpoint.describe), `${endpoint.path} no mezcla los hechos de todo el proveedor`);
  assert(/id o nombre/i.test(endpoint.describe), `${endpoint.path} acepta el proveedor por nombre`);
  assert(/proveedor \(id o nombre\) solo/i.test(endpoint.describe), `${endpoint.path} permite consultar un proveedor solo`);
  assert(/solo los hechos de esa línea/i.test(endpoint.describe), `${endpoint.path} filtra hechos si no hay alias`);
  assert(/velocidadDiaria sale aunque no haya máximo/i.test(endpoint.describe), `${endpoint.path} no apaga la velocidad sin máximo`);
  assert(/canalPedido como lista/i.test(endpoint.describe), `${endpoint.path} admite varios canales`);
  assert(/pedidoMinimoMonto/i.test(endpoint.describe) && /pedidoMinimoCajas/i.test(endpoint.describe), `${endpoint.path} separa monto y cajas`);
  assert(/7 días de venta/i.test(endpoint.describe), `${endpoint.path} cubre 7 días si no hay máximo`);
  assert(/Hay más de un proveedor/i.test(endpoint.describe), `${endpoint.path} documenta el 409 de proveedor`);
  assert(/500 caracteres/i.test(endpoint.describe), `${endpoint.path} avisa el recorte de hechos`);
}

console.log("hechos ok");
