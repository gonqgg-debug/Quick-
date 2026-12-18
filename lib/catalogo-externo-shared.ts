import { FichaError } from "@/lib/fichas-shared";
import { isUuid, normalizarDescripcion } from "@/lib/facturas-shared";

export const CATALOGO_EXTERNO_PAGE = 50;
export const CATALOGO_EXTERNO_MAX_UPSERT = 500;

export type ItemCatalogoExterno = {
  id: string;
  proveedorId: string;
  codigoProveedor: string | null;
  nombre: string;
  presentacion: string | null;
  nombreNorm: string;
  presentacionNorm: string;
  precioLista: number | null;
  unidad: string | null;
  productoId: string | null;
  archivoFuente: string | null;
  activo: boolean;
  creadoEn: string;
  actualizadoEn: string;
};

export type ItemCatalogoExternoGlobal = {
  id: string;
  proveedorId: string;
  proveedorNombre: string;
  codigoProveedor: string | null;
  nombre: string;
  presentacion: string | null;
  precioLista: number | null;
  unidad: string | null;
  productoId: string | null;
  archivoFuente: string | null;
  activo: boolean;
  updatedAt: string;
};

export type ItemCatalogoEntrada = {
  codigoProveedor: string | null;
  nombre: string;
  presentacion: string | null;
  precioLista: number | null;
  unidad: string | null;
  productoId: string | null;
  archivoFuente: string | null;
  activo: boolean;
};

export type ClaveCatalogoExterno =
  | { tipo: "codigo"; codigo: string }
  | { tipo: "nombre"; nombreNorm: string; presentacionNorm: string };

export const CATALOGO_EXTERNO_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/catalogos-externos?q=&proveedorId=&activo=&sinProducto=&cursor=",
    describe:
      "Busca el catálogo externo de todos los proveedores a la vez por código, nombre o presentación, sin distinguir mayúsculas. Página de 50 con cursor (offset en texto). Orden: relevancia si hay q, si no nombre_norm, y siempre desempate por id para no repetir ni saltar filas. Filtra por proveedorId, activo y sinProducto=true (o vinculado=false) para ítems sin productoId. Cada ítem trae id, proveedorId, proveedorNombre, codigoProveedor, nombre, presentacion, precioLista, unidad, productoId, archivoFuente, activo y updatedAt. Cualquier token de agente lee. No es el catálogo de la tienda.",
  },
  {
    method: "GET",
    path: "/api/agent/proveedores/{id}/catalogo-externo?q=&cursor=",
    describe:
      "Catálogo del proveedor, no el de la tienda. Busca por código, nombre o presentación. Página de 50. Cada ítem trae codigoProveedor, presentacion, precioLista, unidad, productoId si ya está ligado y archivoFuente. No mezcla con products.",
  },
  {
    method: "POST",
    path: "/api/agent/proveedores/{id}/catalogo-externo",
    describe:
      "Rodrigo o Phillip cargan hasta 500 ítems. JSON: items [{ codigoProveedor, nombre, presentacion, precioLista, unidad, productoId, archivoFuente, activo }]. Idempotente: si hay código, (proveedorId, codigoProveedor); si no, (proveedorId, nombre normalizado, presentación). Actualiza el que ya existe. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/proveedores/{id}/archivos",
    describe: "Archivos del proveedor: PDF, imagen o audio. Sin bytes. Cada uno trae filename, mime, tipo y la ruta para descargarlo.",
  },
  {
    method: "POST",
    path: "/api/agent/proveedores/{id}/archivos",
    describe:
      "Rodrigo o Phillip suben un PDF, imagen (JPG, PNG, WebP) o audio (MP3, WAV, OGG, M4A, WebM), máximo 8 MB. Multipart: archivo y nota. JSON: base64, filename y nota. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/proveedores/{id}/archivos/{archivoId}",
    describe: "Descarga un archivo del proveedor. Solo con token de agente. No es público.",
  },
] as const;

function texto(value: unknown, max: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const limpio = value.trim().replace(/\s+/g, " ");
  if (!limpio) {
    return null;
  }
  return limpio.slice(0, max);
}

function dinero(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 0) {
    throw new FichaError("El precio de lista no es válido");
  }
  return Math.round(number * 100) / 100;
}

export function normalizarClaveCatalogo(value: string | null | undefined): string {
  const norm = normalizarDescripcion(value ?? null);
  if (norm) {
    return norm;
  }
  return (value ?? "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/\s+/g, " ");
}

export function claveCatalogoExterno(item: { codigoProveedor: string | null; nombre: string; presentacion: string | null }): ClaveCatalogoExterno {
  const codigo = item.codigoProveedor?.trim() ?? "";
  if (codigo) {
    return { tipo: "codigo", codigo };
  }
  return {
    tipo: "nombre",
    nombreNorm: normalizarClaveCatalogo(item.nombre),
    presentacionNorm: normalizarClaveCatalogo(item.presentacion),
  };
}

export function leerItemCatalogo(raw: unknown): ItemCatalogoEntrada {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new FichaError("Cada ítem tiene que ser un objeto");
  }
  const body = raw as Record<string, unknown>;
  const nombre = texto(body.nombre, 240);
  if (!nombre) {
    throw new FichaError("El nombre del ítem es obligatorio");
  }
  const productoId = texto(body.productoId, 40);
  if (productoId && !isUuid(productoId)) {
    throw new FichaError("El productoId no es un UUID");
  }
  return {
    codigoProveedor: texto(body.codigoProveedor, 80),
    nombre,
    presentacion: texto(body.presentacion, 160),
    precioLista: dinero(body.precioLista),
    unidad: texto(body.unidad, 40),
    productoId,
    archivoFuente: texto(body.archivoFuente, 180),
    activo: body.activo === false ? false : true,
  };
}

export function leerItemsCatalogo(raw: unknown): ItemCatalogoEntrada[] {
  if (!Array.isArray(raw)) {
    throw new FichaError("Manda items: un arreglo de hasta 500");
  }
  if (raw.length === 0) {
    throw new FichaError("Manda por lo menos un ítem");
  }
  if (raw.length > CATALOGO_EXTERNO_MAX_UPSERT) {
    throw new FichaError(`El lote máximo es ${CATALOGO_EXTERNO_MAX_UPSERT} ítems`);
  }
  return raw.map((item, index) => {
    try {
      return leerItemCatalogo(item);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Ítem inválido";
      throw new FichaError(`Ítem ${index + 1}: ${message}`);
    }
  });
}

export function sanearBusquedaCatalogo(value: string | null | undefined): string {
  return (value ?? "").replace(/[%*,()\\]/g, " ").trim().slice(0, 80);
}

export function coincideCatalogo(busqueda: string, item: { nombre: string; presentacion: string | null; codigoProveedor: string | null }): boolean {
  return relevanciaCatalogo(busqueda, item) > 0;
}

export function relevanciaCatalogo(
  busqueda: string,
  item: { nombre: string; presentacion: string | null; codigoProveedor: string | null }
): number {
  const q = normalizarClaveCatalogo(busqueda);
  if (!q) {
    return 0;
  }
  const codigo = normalizarClaveCatalogo(item.codigoProveedor);
  const nombre = normalizarClaveCatalogo(item.nombre);
  const presentacion = normalizarClaveCatalogo(item.presentacion);
  const haystack = `${nombre} ${presentacion} ${codigo}`;
  if (codigo && (codigo === q || codigo.startsWith(q) || q.startsWith(codigo))) {
    return 300;
  }
  if (nombre === q) {
    return 200;
  }
  if (haystack.includes(q)) {
    return 100;
  }
  const tokens = q.split(" ").filter((token) => token.length >= 2);
  if (tokens.length > 0 && tokens.every((token) => haystack.includes(token))) {
    return 50 + tokens.length;
  }
  return 0;
}
