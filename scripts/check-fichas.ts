import { FACTURAS_AGENT_ENDPOINTS } from "../lib/facturas-shared";
import { FICHAS_AGENT_ENDPOINTS } from "../lib/fichas-shared";
import {
  aplicarDelta,
  cerrarConteo,
  contactoParaRol,
  deltaConteoParaFijada,
  deltaMovimiento,
  diferenciaConteo,
  diferencias,
  estadoPedidoSiguiente,
  existenciaDeMovimientos,
  existenciaDesdeUltimoConteo,
  existenciaFichaTrasEscritura,
  leerLineasConteo,
  parseInstante,
  teoricaAlMomento,
  unidadesDeRecepcion,
  FichaError,
  fotoRepetida,
  interpretarLineaConocida,
  lineaRestaStock,
  parseCodigosBarras,
  leerCanalesPedido,
  leerNotasProveedor,
  NOTAS_PROVEEDOR_MAX,
  parseCalendario,
  parseFichaProducto,
  puedeAprobarPedido,
  puedeEscribir,
  puedeVerTelefonos,
  sugerirCantidad,
  unidadesContadas,
  unidadesDePedido,
} from "../lib/fichas-shared";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

const rutas = [
  ["PATCH", "/api/agent/catalogo/{id-o-codigoOdoo}"],
  ["GET", "/api/agent/catalogo/{id-o-codigoOdoo}"],
  ["POST", "/api/agent/catalogo/{id-o-codigoOdoo}/fotos"],
  ["GET", "/api/agent/catalogo/{id-o-codigoOdoo}/fotos"],
  ["GET", "/api/agent/catalogo/{id-o-codigoOdoo}/fotos/{fotoId}"],
  ["PATCH", "/api/agent/presentaciones/{id}"],
  ["DELETE", "/api/agent/presentaciones/{id}"],
  ["GET", "/api/agent/producto-proveedor?productoId=&proveedorId="],
  ["POST", "/api/agent/producto-proveedor"],
  ["PATCH", "/api/agent/producto-proveedor/{id}"],
  ["DELETE", "/api/agent/producto-proveedor/{id}"],
  ["GET", "/api/agent/proveedores/{id}"],
  ["PATCH", "/api/agent/proveedores/{id}"],
  ["POST", "/api/agent/proveedores/{id}/contactos"],
  ["PATCH", "/api/agent/proveedores/{id}/contactos/{contactoId}"],
  ["DELETE", "/api/agent/proveedores/{id}/contactos/{contactoId}"],
  ["POST", "/api/agent/inventario/conteos"],
  ["POST", "/api/agent/inventario/conteos/{id}/lineas"],
  ["POST", "/api/agent/inventario/conteos/{id}/cerrar"],
  ["GET", "/api/agent/inventario/existencias?q=&proveedorId=&bajoMinimo=true&cursor=&limit="],
  ["GET", "/api/agent/inventario/movimientos?producto=&desde=&hasta=&tipo="],
  ["GET", "/api/agent/inventario/pendientes"],
  ["POST", "/api/agent/inventario/movimientos"],
  ["GET", "/api/agent/pedidos/sugerido?proveedorId=&fecha="],
  ["POST", "/api/agent/pedidos"],
  ["PATCH", "/api/agent/pedidos/{id}"],
] as const;

for (const [method, path] of rutas) {
  const encontrado = FICHAS_AGENT_ENDPOINTS.find((item) => item.method === method && item.path === path);
  assert(encontrado && encontrado.describe.length > 40, `${method} ${path} tiene que estar en el índice, con un describe`);
}

assert(
  FACTURAS_AGENT_ENDPOINTS.some((item) => item.path.includes("candidatos") && item.describe.includes("codigoProveedor") && item.describe.includes("caja")),
  "los candidatos documentan el código del proveedor y la barra de la caja"
);

assert(puedeEscribir("rodrigo", "ficha") && puedeEscribir("rodrigo", "proveedor") && puedeEscribir("rodrigo", "inventario") && puedeEscribir("rodrigo", "pedido"), "Rodrigo escribe fichas, proveedores, inventario y pedidos");
assert(puedeEscribir("phillip", "ficha") && puedeEscribir("phillip", "presentacion") && puedeEscribir("phillip", "alias"), "Phillip escribe fichas, presentaciones y alias");
assert(!puedeEscribir("phillip", "proveedor") && !puedeEscribir("phillip", "inventario") && !puedeEscribir("phillip", "pedido"), "Phillip no escribe proveedores, inventario ni pedidos");
assert(!puedeEscribir("boris", "ficha") && !puedeEscribir("fred", "alias") && !puedeEscribir("lectura", "presentacion"), "el resto de los bots solo lee");
assert(puedeVerTelefonos("rodrigo") && puedeVerTelefonos("phillip") && !puedeVerTelefonos("fred") && !puedeVerTelefonos("lectura"), "el teléfono del contacto lo ven Rodrigo y Phillip");

const contacto = contactoParaRol(
  { id: "c1", nombre: "Ana", rol: "vendedor", lineasMarcas: "lácteos", principal: true, telefono: "8095550000", whatsapp: "8095550001" },
  "fred"
);
assert(!("telefono" in contacto) && !("whatsapp" in contacto) && contacto.nombre === "Ana", "un bot que no es Rodrigo ni Phillip no recibe el teléfono");
const visible = contactoParaRol(
  { id: "c1", nombre: "Ana", rol: "vendedor", lineasMarcas: null, principal: false, telefono: "8095550000", whatsapp: null },
  "phillip"
);
assert(visible.telefono === "8095550000", "Phillip sí ve el teléfono en proveedores");
assert(leerCanalesPedido("whatsapp, visita").join(",") === "whatsapp,visita", "varios canales en un texto");
assert(leerCanalesPedido(["whatsapp", "visita", "whatsapp"]).join(",") === "whatsapp,visita", "la lista no duplica");
const canales = parseCalendario({ canalPedido: ["whatsapp", "portal"] });
assert(canales.canalPedido?.join(",") === "whatsapp,portal", "el PATCH guarda varios canales");
const minimos = parseCalendario({ pedidoMinimo: 5000, pedidoMinimoCajas: 10 });
assert(minimos.pedidoMinimoMonto === 5000 && minimos.pedidoMinimo === 5000 && minimos.pedidoMinimoCajas === 10, "pedidoMinimo es el monto en RD$ y las cajas van aparte");
assert(leerNotasProveedor("ok") === "ok", "las notas cortas pasan");
let notasLargas = false;
try {
  leerNotasProveedor("x".repeat(NOTAS_PROVEEDOR_MAX + 1));
} catch (error) {
  notasLargas = error instanceof FichaError && error.status === 400;
}
assert(notasLargas, "notas de más de 8000 responden 400");

const parcial = parseFichaProducto({ notas: "nevera", formaVenta: "unidad" });
assert(parcial.patch.notas === "nevera" && parcial.patch.formaVenta === "unidad" && !("contenido" in parcial.patch) && !("precio" in parcial.patch), "el PATCH solo toca los campos enviados");
let contenidoSinUnidad = false;
try {
  parseFichaProducto({ contenido: 500 });
} catch (error) {
  contenidoSinUnidad = error instanceof FichaError && error.message.includes("unidadContenido");
}
assert(contenidoSinUnidad, "el contenido pide su unidad");
const conContenido = parseFichaProducto({ contenido: 1, unidadContenido: "L" });
assert(conContenido.patch.contenido === 1 && conContenido.patch.unidadContenido === "L", "un litro se guarda como L");
const odoo = parseFichaProducto({ codigoOdoo: "  OD-12 " });
assert(odoo.patch.codigoOdoo === "OD-12" && !("nombre" in odoo.patch), "el código de Odoo se puede corregir sin tocar el resto");
const odooVacio = parseFichaProducto({ codigoOdoo: "" });
assert(odooVacio.patch.codigoOdoo === null, "un código de Odoo vacío se quita");
const multiplo = parseFichaProducto({ multiplo: 24 });
assert(multiplo.patch.multiploPedido === 24, "el múltiplo de pedido se edita en la ficha");
assert(unidadesDePedido(24, 12) === 24 && unidadesDePedido(null, 12) === 12, "el múltiplo del producto gana sobre la presentación");
assert(
  FICHAS_AGENT_ENDPOINTS.some((item) => item.method === "GET" && item.path === "/api/agent/inventario/conteos?estado="),
  "se puede listar los conteos"
);
assert(
  FICHAS_AGENT_ENDPOINTS.some((item) => item.method === "GET" && item.path === "/api/agent/inventario/conteos/{id}"),
  "se puede leer un conteo con su preview"
);
assert(
  FICHAS_AGENT_ENDPOINTS.some((item) => item.method === "DELETE" && item.path === "/api/agent/catalogo/{id}/fotos/{fotoId}"),
  "se puede borrar una foto de catálogo"
);
assert(
  FICHAS_AGENT_ENDPOINTS.some((item) => item.method === "PATCH" && item.path.includes("catalogo") && item.describe.includes("codigoOdoo")),
  "el índice dice que el código de Odoo se puede cambiar"
);

let cajaSinPresentacion = false;
try {
  parseCodigosBarras([{ codigo: "7463123456789", tipo: "caja" }]);
} catch (error) {
  cajaSinPresentacion = error instanceof FichaError;
}
assert(cajaSinPresentacion, "un código de caja apunta a una presentación");
const barras = parseCodigosBarras([
  { codigo: "7463123456789", tipo: "caja", presentacionId: "11111111-1111-1111-1111-111111111111" },
  { codigo: "7463123456789", tipo: "caja", presentacionId: "11111111-1111-1111-1111-111111111111" },
]);
assert(barras.length === 1, "un código repetido no se duplica");
assert(fotoRepetida(["abc"], "abc") && !fotoRepetida(["abc"], "def"), "una foto con el mismo hash no se vuelve a guardar");

assert(unidadesContadas({ cantidad: 12, cajas: null, sueltas: null, unidadesPorCaja: null }) === 12, "el conteo en unidades se queda en unidades");
assert(unidadesContadas({ cantidad: null, cajas: 2, sueltas: 3, unidadesPorCaja: 24 }) === 51, "dos cajas de 24 más 3 sueltas son 51 unidades");
const conteo = cerrarConteo(40, 36);
assert(conteo.existencia === 36 && conteo.diferencia === -4, "cerrar el conteo fija la existencia y guarda la diferencia");
assert(cerrarConteo(null, 10).existencia === 10 && cerrarConteo(null, 10).diferencia === 10, "el primer conteo parte de cero");

let stock: number | null = 10;
const alta = aplicarDelta(stock, null, 4);
stock = alta.stock;
assert(alta.estado === "crear" && stock === 14, "una recepción suma unidades de venta");
const repetida = aplicarDelta(stock, { cantidad: 4 }, 4);
assert(repetida.estado === "igual" && repetida.stock === 14, "reenviar la misma recepción no duplica el movimiento");
const corregida = aplicarDelta(stock, { cantidad: 4 }, 6);
stock = corregida.stock;
assert(corregida.estado === "reemplazar" && stock === 16, "si la cantidad recibida cambió, se reemplaza el delta");
const venta = aplicarDelta(stock, null, deltaMovimiento("venta", 3));
stock = venta.stock;
assert(venta.estado === "crear" && stock === 13, "una venta resta unidades");
const ventaRepetida = aplicarDelta(stock, { cantidad: -3 }, deltaMovimiento("venta", 3));
assert(ventaRepetida.estado === "igual" && ventaRepetida.stock === 13, "reenviar la sesión POS no vuelve a restar");
assert(!lineaRestaStock({ productId: null, match: "sin_match" }) && lineaRestaStock({ productId: "p1", match: "match" }), "una venta sin cruce al catálogo no resta");
assert(aplicarDelta(null, null, 4).stock === 4, "la primera recepción abre la existencia en esas unidades");
assert(existenciaDeMovimientos([4, -3, 1]) === 2, "la existencia es la suma de los movimientos");
const recepcion = unidadesDeRecepcion({
  productoId: "p1",
  cantidadComprada: 2,
  unidadesTotales: 48,
  cantidadRecibida: 48,
  unidadesPresentacion: 24,
});
assert(recepcion.mueve && recepcion.unidades === 48 && recepcion.motivo === null, "dos cajas de 24 entran como 48 unidades");
const recepcionParcial = unidadesDeRecepcion({
  productoId: "p1",
  cantidadComprada: 4,
  unidadesTotales: 96,
  cantidadRecibida: 24,
  unidadesPresentacion: 24,
});
assert(recepcionParcial.unidades === 24, "una recepción parcial prorratea las unidades de la presentación");
assert(unidadesDeRecepcion({ productoId: null, cantidadComprada: 2, unidadesTotales: 48, cantidadRecibida: 48, unidadesPresentacion: 24 }).motivo === "Sin ligar", "sin producto no mueve stock");
assert(
  unidadesDeRecepcion({ productoId: "p1", cantidadComprada: 1, unidadesTotales: 24, cantidadRecibida: 24, unidadesPresentacion: null }).unidades === 24,
  "si la línea ya trae unidades de venta, mueve aunque el catálogo no marque presentación de compra"
);
assert(
  unidadesDeRecepcion({ productoId: "p1", cantidadComprada: 2, unidadesTotales: null, cantidadRecibida: 2, unidadesPresentacion: null }).motivo === "Sin presentación",
  "sin presentación ni unidades de venta no mueve stock"
);
const conteoNuevo = diferenciaConteo({ teorica: 10, anaquel: 4, deposito: 0 });
assert(conteoNuevo.aplica && conteoNuevo.contada === 4 && conteoNuevo.diferencia === -6, "anaquel 4 y depósito 0 ajustan contra el teórico");
assert(diferenciaConteo({ teorica: 10, anaquel: 4, deposito: null }).motivo === "Falta el depósito", "sin depósito el conteo no se aplica");
assert(diferenciaConteo({ teorica: 10, anaquel: null, deposito: null }).motivo === "No contado", "null en las dos ubicaciones es no contado");
assert(leerLineasConteo([{ productoId: "p1", anaquel: 0, deposito: null }])[0]?.anaquel === 0, "cero en el anaquel es contado y vacío");
const teorica = teoricaAlMomento(
  [
    { id: "venta", cantidad: -3, ocurridoEn: "2026-12-14T18:00:00.000Z" },
    { id: "conteo", cantidad: -1, ocurridoEn: "2026-12-14T22:00:00.000Z" },
    { id: "venta-tarde", cantidad: -2, ocurridoEn: "2026-12-15T02:00:00.000Z" },
  ],
  "2026-12-14T22:00:00.000Z",
  "conteo"
);
assert(teorica === -3, "el teórico del conteo no incluye el propio ajuste ni las ventas posteriores");
assert(!Number.isNaN(parseInstante("2026-12-11 17:03:28.072523+00")), "el instante de Postgres con +00 se puede comparar");

const erdinger = [
  { id: "venta", tipo: "venta", cantidad: -1, ocurridoEn: "2026-12-11T05:25:44.218Z" },
  { id: "conteo", tipo: "conteo", cantidad: 0, cantidadFijada: 0, ocurridoEn: "2026-12-11T17:03:28.072Z" },
  { id: "recepcion", tipo: "recepcion", cantidad: 24, ocurridoEn: "2026-12-16T16:28:12.758Z" },
];
assert(existenciaDeMovimientos(erdinger.map((item) => item.cantidad)) === 23, "la suma cruda incluye la venta anterior al conteo");
assert(existenciaDesdeUltimoConteo(erdinger) === 24, "desde el conteo a 0 la recepción deja 24");
const deltaErdinger = deltaConteoParaFijada(erdinger, { id: "conteo", ocurridoEn: "2026-12-11T17:03:28.072Z", fijada: 0 });
assert(deltaErdinger === 1, "el conteo a 0 tiene que absorber la venta de -1");
const libroErdinger = erdinger.map((item) => (item.id === "conteo" ? { ...item, cantidad: deltaErdinger } : item));
assert(existenciaDeMovimientos(libroErdinger.map((item) => item.cantidad)) === 24, "con el conteo reajustado la suma coincide con lo contado más lo posterior");
assert(existenciaFichaTrasEscritura(0, 23, true) === 23, "si el movimiento ya está en el libro, la ficha sigue la suma y no un valor viejo");
assert(existenciaFichaTrasEscritura(0, 23, false) === 0, "antes de escribir se puede partir de la ficha");

const presidente = [
  { id: "v1", tipo: "venta", cantidad: -15, ocurridoEn: "2026-12-11T05:00:00.000Z" },
  { id: "c", tipo: "conteo", cantidad: 115, cantidadFijada: 115, ocurridoEn: "2026-12-11T17:02:58.000Z" },
  { id: "v2", tipo: "venta", cantidad: -113, ocurridoEn: "2026-12-15T18:00:00.000Z" },
  { id: "r", tipo: "recepcion", cantidad: 192, ocurridoEn: "2026-12-16T16:28:49.000Z" },
];
assert(existenciaDeMovimientos(presidente.map((item) => item.cantidad)) === 179, "ficha incremental = suma cruda 179");
assert(existenciaDesdeUltimoConteo(presidente) === 194, "el libro desde el conteo es 115 − 113 + 192 = 194");
assert(deltaConteoParaFijada(presidente, { id: "c", ocurridoEn: "2026-12-11T17:02:58.000Z", fijada: 115 }) === 130, "el conteo absorbe las 15 ventas previas");

const sugerido = sugerirCantidad({ maximo: 50, existencia: 11, unidadesPorCaja: 12, ultimoCosto: 18.5, unidadesVendidas28: 56 });
assert(sugerido.cajas === 4 && sugerido.unidades === 48 && sugerido.velocidadDiaria === 2 && sugerido.ultimoCosto === 18.5, "el pedido sugerido redondea hacia arriba a la caja y trae el costo y la velocidad");
assert(sugerirCantidad({ maximo: 10, existencia: 10, unidadesPorCaja: 6, ultimoCosto: null, unidadesVendidas28: 0 }).cajas === 0, "si ya está en el máximo no se piden cajas");
assert(sugerirCantidad({ maximo: null, existencia: 2, unidadesPorCaja: 6, ultimoCosto: null, unidadesVendidas28: 0 }).motivo === "Sin máximo", "sin máximo y sin venta no se inventa un pedido");
const cobertura = sugerirCantidad({ maximo: null, existencia: 2, unidadesPorCaja: 6, ultimoCosto: null, unidadesVendidas28: 28 });
assert(cobertura.cajas === 1 && cobertura.unidades === 6 && cobertura.motivo === "Sin máximo: 7 días de venta", "sin máximo pide 7 días de venta");

assert(!puedeAprobarPedido("rodrigo") && !puedeAprobarPedido("phillip") && puedeAprobarPedido("persona"), "un bot no aprueba un pedido");
let botAprueba = false;
try {
  estadoPedidoSiguiente("borrador", "aprobado", "rodrigo");
} catch (error) {
  botAprueba = error instanceof FichaError && error.status === 403;
}
assert(botAprueba, "pasar un pedido a aprobado con un bot responde 403");
assert(estadoPedidoSiguiente("borrador", "aprobado", "persona") === "aprobado", "una persona sí aprueba el borrador");
let enviadoSinAprobar = false;
try {
  estadoPedidoSiguiente("borrador", "enviado", "rodrigo");
} catch (error) {
  enviadoSinAprobar = error instanceof FichaError;
}
assert(enviadoSinAprobar, "no se envía un pedido que nadie aprobó");

const conocida = interpretarLineaConocida({
  descripcion: "Leche entera 1L",
  alias: ["leche entera 1l"],
  unidadesEmpaque: 12,
  presentacion: "caja",
  cantidadComprada: 3,
  costoPorPresentacion: 600,
  unidadesEnLinea: null,
});
assert(conocida.ligada && !conocida.pregunta && conocida.unidadesPorPresentacion === 12 && conocida.unidadesTotales === 36 && conocida.costoUnitario === 50, "con alias y presentación de compra la línea queda ligada y en unidades, sin pregunta");
const nueva = interpretarLineaConocida({
  descripcion: "Yogurt de guayaba",
  alias: ["leche entera 1l"],
  unidadesEmpaque: 12,
  presentacion: null,
  cantidadComprada: 1,
  costoPorPresentacion: 40,
  unidadesEnLinea: null,
});
assert(!nueva.ligada && nueva.pregunta, "un producto que no está en los alias sí queda para preguntar");

const cambios = diferencias({ notas: "vieja", costo: 10 }, { notas: "nueva", costo: 10 });
assert(cambios.length === 1 && cambios[0]?.campo === "notas" && cambios[0]?.antes === "vieja" && cambios[0]?.despues === "nueva", "el historial guarda el antes y el después de lo que cambió");

console.log("fichas ok");
