import { FichaError } from "../lib/fichas-shared";
import {
  DUPLICADOS_AGENT_ENDPOINTS,
  agruparDuplicados,
  leerAplicarFusion,
  normalizarNombreProducto,
  type ProductoParaDuplicado,
} from "../lib/duplicados-shared";

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}

function producto(parcial: Partial<ProductoParaDuplicado> & Pick<ProductoParaDuplicado, "id" | "nombre">): ProductoParaDuplicado {
  return {
    codigoOdoo: null,
    codigoBarras: null,
    codigos: [],
    stock: 0,
    ventas30: 0,
    activo: true,
    ...parcial,
  };
}

assert(normalizarNombreProducto("  Coca-Cola 1 L ") === normalizarNombreProducto("coca cola 1000 ml"), "un litro y 1000 ml son el mismo nombre");
assert(normalizarNombreProducto("Café 1kg") === normalizarNombreProducto("cafe 1000 g"), "un kilo y 1000 g son el mismo nombre");
assert(normalizarNombreProducto("Agua  500ml") === "agua 500ml", "se quitan acentos y espacios de más");

const grupos = agruparDuplicados([
  producto({ id: "a", nombre: "Coca Cola 1L", codigoOdoo: "CC1", codigoBarras: "7501000000011", stock: 4, ventas30: 12 }),
  producto({ id: "b", nombre: "Coca-Cola 1000 ml", codigoOdoo: "CC2", stock: 1, ventas30: 3 }),
  producto({ id: "c", nombre: "Leche entera", codigoBarras: "7460000000001", codigoOdoo: "LE1" }),
  producto({ id: "d", nombre: "Leche descremada", codigos: ["7460000000001"], codigoOdoo: "LE2" }),
  producto({ id: "e", nombre: "Pan", codigoOdoo: "PAN" }),
]);
assert(grupos.length === 2, "solo salen los grupos con más de un producto");
const colas = grupos.find((grupo) => grupo.productos.some((item) => item.id === "a"));
const leches = grupos.find((grupo) => grupo.productos.some((item) => item.id === "c"));
assert(colas && colas.motivo === "nombre" && colas.productos.map((item) => item.codigoOdoo).sort().join(",") === "CC1,CC2", "el mismo nombre junta los códigos de Odoo");
assert(colas.productos[0].stock === 4 || colas.productos[1].stock === 4, "el grupo conserva el stock");
assert(leches && leches.motivo === "barras" && leches.clave === "7460000000001", "el mismo código de barras junta productos con otro nombre");
assert(!grupos.some((grupo) => grupo.productos.some((item) => item.id === "e")), "un producto solo no es sospechoso");

assert(leerAplicarFusion(false) === false && leerAplicarFusion(true) === true, "aplicar acepta true y false");
let aplicarMalo = false;
try {
  leerAplicarFusion("si");
} catch (error) {
  aplicarMalo = error instanceof FichaError;
}
assert(aplicarMalo, "aplicar distinto de true o false se rechaza");

for (const endpoint of DUPLICADOS_AGENT_ENDPOINTS) {
  assert(endpoint.describe.length > 40, `${endpoint.method} ${endpoint.path} tiene que estar documentado`);
}

console.log("duplicados ok");
