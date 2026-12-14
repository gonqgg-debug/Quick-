import { FichaError } from "@/lib/fichas-shared";

export type ProductoParaDuplicado = {
  id: string;
  nombre: string;
  codigoOdoo: string | null;
  codigoBarras: string | null;
  codigos: string[];
  stock: number | null;
  ventas30: number;
  activo: boolean;
};

export type MotivoDuplicado = "nombre" | "barras" | "nombre_y_barras";

export type GrupoDuplicado = {
  motivo: MotivoDuplicado;
  clave: string;
  productos: ProductoParaDuplicado[];
};

export const DUPLICADOS_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/productos/duplicados-sospechosos",
    describe:
      "Grupos de productos con el mismo nombre normalizado (sin acentos, mayúsculas ni espacios de más, y el tamaño en la misma unidad) o el mismo código de barras. Cada uno trae stock, ventas de los últimos 30 días y código de Odoo. Los ya fusionados no salen.",
  },
  {
    method: "POST",
    path: "/api/agent/productos/{id}/fusionar",
    describe:
      "Rodrigo o Phillip fusionan duplicados en el producto de la ruta. JSON: duplicados (ids o códigos de Odoo) y aplicar. Con aplicar false devuelve el preview de movimientos, ligues, presentaciones, fotos y proveedores que se moverían, y los códigos de Odoo que quedarían como alias. Con aplicar true lo hace y deja los otros inactivos, sin borrarlos. La carga de ventas sigue ligando esos códigos.",
  },
] as const;

function numeroMedida(raw: string): number {
  const number = Number(raw.replace(",", "."));
  return Number.isFinite(number) ? number : 0;
}

function reemplazarMedida(texto: string, unidades: string, factor: number, sufijo: string): string {
  return texto.replace(new RegExp(`(\\d+(?:[.,]\\d+)?)\\s*(?:${unidades})\\b`, "g"), (_, cantidad: string) => {
    return `${Math.round(numeroMedida(cantidad) * factor)}${sufijo}`;
  });
}

/** Nombre comparable: minúsculas, sin acentos, espacios simples y el tamaño en ml o g. */
export function normalizarNombreProducto(nombre: string): string {
  let texto = nombre.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
  texto = reemplazarMedida(texto, "mililitros|mililitro|mls|ml", 1, "ml");
  texto = reemplazarMedida(texto, "litros|litro|lts|lt|l", 1000, "ml");
  texto = reemplazarMedida(texto, "kilogramos|kilogramo|kilos|kilo|kg", 1000, "g");
  texto = reemplazarMedida(texto, "gramos|gramo|grs|gr|g", 1, "g");
  texto = reemplazarMedida(texto, "onzas|onza|oz", 1, "oz");
  texto = reemplazarMedida(texto, "libras|libra|lbs|lb", 1, "lb");
  return texto.replace(/[^a-z0-9]+/g, " ").trim().replace(/\s+/g, " ");
}

export function normalizarBarras(codigo: string | null | undefined): string | null {
  if (!codigo) {
    return null;
  }
  const limpio = codigo.trim().replace(/\s+/g, "");
  return limpio.length >= 4 ? limpio : null;
}

export function leerAplicarFusion(value: unknown): boolean {
  if (value === true) {
    return true;
  }
  if (value === false) {
    return false;
  }
  throw new FichaError("aplicar tiene que ser true o false");
}

export function agruparDuplicados(productos: readonly ProductoParaDuplicado[]): GrupoDuplicado[] {
  const padre = new Map<string, string>();
  const encontrar = (id: string): string => {
    const actual = padre.get(id) ?? id;
    if (actual === id) {
      return id;
    }
    const raiz = encontrar(actual);
    padre.set(id, raiz);
    return raiz;
  };
  const unir = (a: string, b: string) => {
    const raizA = encontrar(a);
    const raizB = encontrar(b);
    if (raizA !== raizB) {
      padre.set(raizB, raizA);
    }
  };
  const nombreDe = new Map<string, string>();
  const porNombre = new Map<string, string[]>();
  const porBarras = new Map<string, string[]>();
  for (const producto of productos) {
    padre.set(producto.id, producto.id);
    const nombre = normalizarNombreProducto(producto.nombre);
    nombreDe.set(producto.id, nombre);
    if (nombre.length >= 3) {
      const lista = porNombre.get(nombre) ?? [];
      lista.push(producto.id);
      porNombre.set(nombre, lista);
    }
    const vistos = new Set<string>();
    for (const codigo of [producto.codigoBarras, ...producto.codigos]) {
      const barras = normalizarBarras(codigo);
      if (!barras || vistos.has(barras)) {
        continue;
      }
      vistos.add(barras);
      const lista = porBarras.get(barras) ?? [];
      lista.push(producto.id);
      porBarras.set(barras, lista);
    }
  }
  for (const ids of Array.from(porNombre.values())) {
    for (let index = 1; index < ids.length; index += 1) {
      unir(ids[0], ids[index]);
    }
  }
  for (const ids of Array.from(porBarras.values())) {
    for (let index = 1; index < ids.length; index += 1) {
      unir(ids[0], ids[index]);
    }
  }

  const miembros = new Map<string, ProductoParaDuplicado[]>();
  for (const producto of productos) {
    const raiz = encontrar(producto.id);
    const lista = miembros.get(raiz) ?? [];
    lista.push(producto);
    miembros.set(raiz, lista);
  }

  const grupos: GrupoDuplicado[] = [];
  for (const lista of Array.from(miembros.values())) {
    if (lista.length < 2) {
      continue;
    }
    const conteoNombre = new Map<string, number>();
    for (const producto of lista) {
      const nombre = nombreDe.get(producto.id) ?? "";
      if (nombre.length >= 3) {
        conteoNombre.set(nombre, (conteoNombre.get(nombre) ?? 0) + 1);
      }
    }
    const comparteNombre = Array.from(conteoNombre.values()).some((cantidad) => cantidad > 1);
    const dueno = new Map<string, string>();
    let comparteBarras = false;
    for (const producto of lista) {
      for (const codigo of [producto.codigoBarras, ...producto.codigos]) {
        const barras = normalizarBarras(codigo);
        if (!barras) {
          continue;
        }
        const previo = dueno.get(barras);
        if (previo && previo !== producto.id) {
          comparteBarras = true;
        }
        dueno.set(barras, producto.id);
      }
    }
    const motivo: MotivoDuplicado = comparteNombre && comparteBarras ? "nombre_y_barras" : comparteBarras ? "barras" : "nombre";
    const nombreClave = Array.from(conteoNombre.entries()).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], "es"))[0]?.[0] ?? "";
    const barrasClave = Array.from(dueno.keys()).sort((a, b) => a.localeCompare(b))[0] ?? "";
    grupos.push({
      motivo,
      clave: motivo === "barras" ? barrasClave : nombreClave,
      productos: [...lista].sort((a, b) => a.nombre.localeCompare(b.nombre, "es")),
    });
  }
  grupos.sort((a, b) => b.productos.length - a.productos.length || a.clave.localeCompare(b.clave, "es"));
  return grupos;
}
