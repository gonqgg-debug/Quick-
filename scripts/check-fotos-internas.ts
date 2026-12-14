import { readFileSync } from "node:fs";
import { FichaError } from "../lib/fichas-shared";
import {
  FOTOS_INTERNAS_AGENT_ENDPOINTS,
  FOTOS_INTERNAS_LOTE_MAX,
  leerIdsFotoInterna,
  leerOrigenFotoInterna,
  leerTipoFotoInterna,
  parseFotoInternaMeta,
  tipoInternoDesdeCatalogo,
} from "../lib/fotos-internas-shared";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const rutas = [
  ["POST", "/api/agent/productos/{id}/fotos-internas"],
  ["GET", "/api/agent/productos/{id}/fotos-internas"],
  ["GET", "/api/agent/productos/{id}/fotos-internas/{fotoId}"],
  ["DELETE", "/api/agent/productos/{id}/fotos-internas/{fotoId}"],
  ["GET", "/api/agent/fotos-internas?productos=&tipo="],
  ["GET", "/api/agent/productos/fotos-internas?ids=&tipo="],
  ["POST", "/api/agent/catalogo/{id}/fotos/{fotoId}/mover-a-internas"],
] as const;

for (const [method, path] of rutas) {
  const encontrado = FOTOS_INTERNAS_AGENT_ENDPOINTS.find((item) => item.method === method && item.path === path);
  assert(encontrado && encontrado.describe.length > 40, `${method} ${path} tiene que estar en el índice`);
  assert(
    /catálogo|tienda|ficha/.test(encontrado.describe),
    `${method} ${path} tiene que decir que no sale en la tienda ni en la ficha`
  );
}

const meta = parseFotoInternaMeta(
  {
    tipo: "Empaque o caja",
    origen: "Recepción",
    fecha: "2026-12-11",
    nota: "  caja abierta  ",
    subidoPor: "  Ana  ",
    conteoId: "",
    facturaId: "11111111-1111-1111-1111-111111111111",
  },
  "phillip",
  "2026-12-01"
);
assert(meta.tipo === "empaque" && meta.origen === "recepcion", "empaque o caja y recepción se normalizan");
assert(meta.nota === "caja abierta" && meta.subidoPor === "Ana", "la nota y quién subió se recortan");
assert(meta.conteoId === null && meta.facturaId === "11111111-1111-1111-1111-111111111111", "el conteo vacío no se liga y la factura sí");
assert(!("fotoUrl" in meta), "la foto interna no trae foto de catálogo");

const porDefecto = parseFotoInternaMeta({ tipo: "barras", origen: "conteo" }, "rodrigo", "2026-12-11");
assert(porDefecto.fecha === "2026-12-11" && porDefecto.subidoPor === "rodrigo" && porDefecto.nota === null, "fecha y autor salen del token si no vienen");
assert(leerTipoFotoInterna("caja") === "empaque" && leerOrigenFotoInterna("factura") === "factura", "caja es empaque");
assert(tipoInternoDesdeCatalogo("codigo") === "barras" && tipoInternoDesdeCatalogo("frente") === "frente", "la foto de código de la ficha pasa a barras");

assert(leerIdsFotoInterna(" a, b, a ").join(",") === "a,b", "los ids del lote se parten y no se repiten");
let loteLargo = false;
try {
  leerIdsFotoInterna(Array.from({ length: FOTOS_INTERNAS_LOTE_MAX + 1 }, (_, index) => `p${index}`).join(","));
} catch (error) {
  loteLargo = error instanceof FichaError;
}
assert(loteLargo, "el lote rechaza más de 40 productos");

let tipoMalo = false;
try {
  parseFotoInternaMeta({ tipo: "codigo", origen: "conteo" }, "phillip", "2026-12-11");
} catch (error) {
  tipoMalo = error instanceof FichaError && error.message.includes("empaque o caja");
}
assert(tipoMalo, "un tipo de la ficha no vale como foto interna");

const catalogo = ["lib/catalog.ts", "lib/catalog-collections.ts", "lib/catalog-recommendations.ts"]
  .map((path) => readFileSync(path, "utf8"))
  .join("\n");
assert(!catalogo.includes("producto_fotos_internas") && !catalogo.includes("fotos-internas"), "el catálogo público no lee la galería interna");
assert(!catalogo.includes("fotosInternas"), "el catálogo público no arma la galería interna");

const ficha = readFileSync("lib/fichas.ts", "utf8");
assert(!ficha.includes("producto_fotos_internas"), "la ficha sigue leyendo solo producto_fotos");
assert(ficha.includes('from("producto_fotos")'), "las fotos de la ficha siguen en su tabla");

const guardado = readFileSync("lib/fotos-internas.ts", "utf8");
assert(!guardado.includes("foto_url"), "guardar una foto interna no escribe la foto del catálogo");
assert(!guardado.includes("producto.actualizado") && !guardado.includes("guardarFotoProducto"), "no publica ni reutiliza la foto de la ficha");
assert(guardado.includes("producto_fotos_internas") && guardado.includes('public: false'), "van a su tabla y a un bucket privado");

console.log("fotos internas ok");
