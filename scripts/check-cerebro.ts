import { readFileSync } from "node:fs";
import { AGENT_ROLES, rolPuede } from "../lib/agent-auth";
import {
  CATALOGO_EXTERNO_AGENT_ENDPOINTS,
  CATALOGO_EXTERNO_MAX_UPSERT,
  claveCatalogoExterno,
  coincideCatalogo,
  leerItemsCatalogo,
  relevanciaCatalogo,
} from "../lib/catalogo-externo-shared";
import { FichaError } from "../lib/fichas-shared";
import { HECHOS_NEGOCIO_AGENT_ENDPOINTS, HECHOS_NEGOCIO_ESCRIBEN, leerAltaHechoNegocio } from "../lib/hechos-negocio-shared";
import { LEGAL_AGENT_ENDPOINTS, RRHH_AGENT_ENDPOINTS } from "../lib/rrhh-agent-shared";
import { sniffProveedorArchivo } from "../lib/proveedor-archivos";
import { OPERACION_BOTS } from "../lib/operacion-shared";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

assert((AGENT_ROLES as readonly string[]).includes("iris"), "Iris está en los roles de agente");
assert(rolPuede("rodrigo", ["fred"]), "Rodrigo entra en cualquier escritura");
assert(rolPuede("rodrigo", ["iris"]), "Rodrigo también entra en las de Iris");
assert(rolPuede("iris", ["iris", "rodrigo"]), "Iris entra si está en la lista");
assert(!rolPuede("iris", ["fred"]), "Iris no escribe caja ni banco");
assert(!rolPuede("iris", ["phillip"]), "Iris no escribe el catálogo de Phillip");
assert(!rolPuede("lectura", ["rodrigo"]), "el token de lectura no escribe");
assert(!rolPuede("phillip", ["fred"]), "Phillip no gana el bypass de Rodrigo");

assert((OPERACION_BOTS as readonly string[]).includes("iris"), "Iris abre decisiones");

const conCodigo = claveCatalogoExterno({ codigoProveedor: "A-1", nombre: "Coca 2L", presentacion: "botella" });
assert(conCodigo.tipo === "codigo" && conCodigo.codigo === "A-1", "con código la clave es el código");
const sinCodigo = claveCatalogoExterno({ codigoProveedor: null, nombre: "Coca-Cola 2L", presentacion: "Botella" });
assert(sinCodigo.tipo === "nombre" && sinCodigo.nombreNorm.includes("coca") && sinCodigo.presentacionNorm.includes("botella"), "sin código usa nombre y presentación");

assert(coincideCatalogo("coca 2l", { nombre: "Coca-Cola 2L", presentacion: null, codigoProveedor: "X" }), "el texto del contexto pega en el catálogo externo");
assert(!coincideCatalogo("sprite", { nombre: "Coca-Cola 2L", presentacion: null, codigoProveedor: null }), "otro producto no pega");
assert(
  relevanciaCatalogo("ACE-1", { nombre: "Aceite", presentacion: null, codigoProveedor: "ACE-1" }) >
    relevanciaCatalogo("ACE-1", { nombre: "Aceite ACE-1 extra", presentacion: null, codigoProveedor: null }),
  "el código del proveedor pesa más que el nombre"
);

const lote = leerItemsCatalogo([{ nombre: "Aceite", codigoProveedor: "ACE-1", precioLista: 10 }]);
assert(lote.length === 1 && lote[0]?.nombre === "Aceite", "lee un ítem del lote");

let demasiado = false;
try {
  leerItemsCatalogo(Array.from({ length: CATALOGO_EXTERNO_MAX_UPSERT + 1 }, () => ({ nombre: "x" })));
} catch (error) {
  demasiado = error instanceof FichaError && /500/.test(error.message);
}
assert(demasiado, "más de 500 ítems responde error");

const hecho = leerAltaHechoNegocio({ sujetoTipo: "proveedor", sujetoId: "11111111-1111-1111-1111-111111111111", texto: "Pide con 48 horas" });
assert(hecho.sujetoTipo === "proveedor" && hecho.texto.includes("48"), "el hecho de negocio guarda el texto");
assert(
  (HECHOS_NEGOCIO_ESCRIBEN as readonly string[]).includes("iris") &&
    (HECHOS_NEGOCIO_ESCRIBEN as readonly string[]).includes("troy") &&
    !(HECHOS_NEGOCIO_ESCRIBEN as readonly string[]).includes("oscar"),
  "Iris y Troy escriben hechos; Oscar no tiene token"
);

const pdf = sniffProveedorArchivo(Uint8Array.from([0x25, 0x50, 0x44, 0x46, 0x2d, 0x31, 0x2e, 0x34]));
assert(pdf === "application/pdf", "un PDF se reconoce");
const mp3 = sniffProveedorArchivo(Uint8Array.from([0x49, 0x44, 0x33, 0x04, 0x00]));
assert(mp3 === "audio/mpeg", "un MP3 se reconoce");

const rutasCatalogo = [
  ["GET", "/api/agent/catalogos-externos?q=&proveedorId=&activo=&sinProducto=&cursor="],
  ["GET", "/api/agent/proveedores/{id}/catalogo-externo?q=&cursor="],
  ["POST", "/api/agent/proveedores/{id}/catalogo-externo"],
  ["GET", "/api/agent/proveedores/{id}/archivos"],
  ["POST", "/api/agent/proveedores/{id}/archivos"],
  ["GET", "/api/agent/proveedores/{id}/archivos/{archivoId}"],
] as const;
for (const [method, path] of rutasCatalogo) {
  assert(
    CATALOGO_EXTERNO_AGENT_ENDPOINTS.some((item) => item.method === method && item.path === path && item.describe.length > 20),
    `${method} ${path} en el índice`
  );
}
const catalogoGlobal = CATALOGO_EXTERNO_AGENT_ENDPOINTS.find((item) => item.path.includes("catalogos-externos"));
assert(catalogoGlobal && /sinProducto/i.test(catalogoGlobal.describe) && /desempate por id/i.test(catalogoGlobal.describe), "el catálogo externo documenta sinProducto y el desempate por id");

const rutasHechos = [
  ["GET", "/api/agent/hechos-negocio?producto=&proveedor=&sujetoTipo=&q=&activo="],
  ["POST", "/api/agent/hechos-negocio"],
  ["PATCH", "/api/agent/hechos-negocio/{id}"],
  ["DELETE", "/api/agent/hechos-negocio/{id}"],
] as const;
for (const [method, path] of rutasHechos) {
  assert(
    HECHOS_NEGOCIO_AGENT_ENDPOINTS.some((item) => item.method === method && item.path === path && item.describe.length > 20),
    `${method} ${path} en el índice`
  );
}

assert(RRHH_AGENT_ENDPOINTS.some((item) => item.path === "/api/agent/rrhh/empleados?q=&estatus=&tiendaId="), "empleados en el índice");
assert(RRHH_AGENT_ENDPOINTS.some((item) => item.path === "/api/agent/rrhh/nominas/{id}/cerrar"), "cerrar nómina en el índice");
assert(LEGAL_AGENT_ENDPOINTS.some((item) => item.path === "/api/agent/legal/prestamos/{id}/pagos"), "pagos de préstamo en el índice");
assert(
  RRHH_AGENT_ENDPOINTS.every((item) => /Rodrigo/i.test(item.describe)) && LEGAL_AGENT_ENDPOINTS.every((item) => /Rodrigo/i.test(item.describe)),
  "RRHH y legal documentan a Rodrigo"
);

const sqlTipo = readFileSync("supabase/migrations/20261218010000_caja_turnos_tipo.sql", "utf8");
assert(sqlTipo.includes("idx_caja_turnos_fecha_turno_tipo"), "migración de tipo de turno");
assert(sqlTipo.includes("disashop"), "backfill Disashop desde notas");

const sql = readFileSync("supabase/migrations/20261217020000_catalogo_externo_hechos.sql", "utf8");
for (const table of ["catalogo_externo_proveedor", "archivos_proveedor", "hechos_negocio"]) {
  assert(sql.includes(`create table if not exists public.${table}`), `migración crea ${table}`);
  assert(sql.includes(`revoke all on table public.${table}`), `${table} no es público`);
}
assert(sql.includes("idx_catalogo_externo_codigo"), "único por código del proveedor");
assert(sql.includes("idx_catalogo_externo_nombre"), "único por nombre y presentación");

const envExample = readFileSync(".env.example", "utf8");
assert(envExample.includes("AGENT_TOKEN_IRIS"), "el ejemplo documenta el token de Iris");

const index = readFileSync("app/api/agent/route.ts", "utf8");
assert(index.includes("RRHH_AGENT_ENDPOINTS") && index.includes("CATALOGO_EXTERNO_AGENT_ENDPOINTS"), "GET /api/agent lista las áreas nuevas");
assert(/Iris no borra compras/i.test(index), "el índice dice lo que Iris no puede");
assert(/Rodrigo escribe todo/i.test(index), "el índice dice que Rodrigo escribe todo");

console.log("check-cerebro ok");
