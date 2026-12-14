import { FichaError } from "@/lib/fichas-shared";

/** Tipos de la galería interna. "empaque" cubre empaque o caja. No son los tipos de la ficha. */
export const TIPOS_FOTO_INTERNA = ["frente", "barras", "etiqueta", "empaque", "estante"] as const;
export const ORIGENES_FOTO_INTERNA = ["conteo", "factura", "recepcion"] as const;

export type TipoFotoInterna = (typeof TIPOS_FOTO_INTERNA)[number];
export type OrigenFotoInterna = (typeof ORIGENES_FOTO_INTERNA)[number];

export const FOTOS_INTERNAS_LOTE_MAX = 40;
export const FOTOS_INTERNAS_POR_PRODUCTO = 8;
const NOTA_MAX = 500;
const NOMBRE_MAX = 80;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

const TIPO_ALIAS: Record<string, TipoFotoInterna> = {
  frente: "frente",
  barra: "barras",
  barras: "barras",
  "codigo de barras": "barras",
  etiqueta: "etiqueta",
  empaque: "empaque",
  caja: "empaque",
  "empaque o caja": "empaque",
  "empaque de caja": "empaque",
  estante: "estante",
};

const ORIGEN_ALIAS: Record<string, OrigenFotoInterna> = {
  conteo: "conteo",
  factura: "factura",
  recepcion: "recepcion",
};

export type FotoInternaMeta = {
  tipo: TipoFotoInterna;
  fecha: string;
  origen: OrigenFotoInterna;
  nota: string | null;
  subidoPor: string;
  conteoId: string | null;
  facturaId: string | null;
};

export type FotoInterna = FotoInternaMeta & {
  id: string;
  productoId: string;
  actor: string;
  mime: string;
  nombre: string | null;
};

export const FOTOS_INTERNAS_AGENT_ENDPOINTS = [
  {
    method: "POST",
    path: "/api/agent/productos/{id}/fotos-internas",
    describe:
      "Cualquier token de agente sube una foto de referencia interna. JSON: tipo (frente, barras, etiqueta, empaque o caja, estante), origen (conteo, factura o recepcion), fecha YYYY-MM-DD, nota, subidoPor, conteoId, facturaId y base64. Multipart: el archivo en foto y el resto como texto. JPG, PNG o WebP, hasta 4 MB. La misma foto no se duplica. No cambia la foto del catálogo, no entra en la ficha y no sale en la tienda.",
  },
  {
    method: "GET",
    path: "/api/agent/productos/{id}/fotos-internas",
    describe:
      "Lista las fotos internas de ese producto. tipo filtra frente, barras, etiqueta, empaque o estante. Cada una trae fecha, origen, quién la subió, nota, conteoId, facturaId y la ruta para descargarla. No son la foto del catálogo ni cuentan en la ficha.",
  },
  {
    method: "GET",
    path: "/api/agent/productos/{id}/fotos-internas/{fotoId}",
    describe: "Descarga una foto interna. Solo responde con un token de agente. La ruta no es pública y no se usa en la tienda ni como foto del catálogo.",
  },
  {
    method: "DELETE",
    path: "/api/agent/productos/{id}/fotos-internas/{fotoId}",
    describe: "Borra una foto interna de ese producto. Cualquier token de agente puede hacerlo. No toca la foto del catálogo ni las fotos de la ficha.",
  },
  {
    method: "GET",
    path: "/api/agent/fotos-internas?productos=&tipo=",
    describe:
      "Fotos de referencia de varios productos a la vez, para comparar una foto nueva y sugerir cuál es. productos son uuids o códigos de Odoo, separados por coma, hasta 40. tipo es opcional. Devuelve hasta 8 fotos recientes por producto, con la ruta de descarga. No salen en la tienda ni en la ficha ni en el catálogo.",
  },
  {
    method: "GET",
    path: "/api/agent/productos/fotos-internas?ids=&tipo=",
    describe:
      "La misma lista que /api/agent/fotos-internas. Acepta ids o productos. No salen en la tienda ni en la ficha ni en el catálogo.",
  },
  {
    method: "POST",
    path: "/api/agent/catalogo/{id}/fotos/{fotoId}/mover-a-internas",
    describe:
      "Rodrigo o Phillip pasan una foto del catálogo a la galería interna sin volver a subirla. La foto deja de estar en la ficha. JSON opcional: tipo, origen (si no viene, queda conteo), nota, conteoId y facturaId. El tipo codigo de la ficha pasa a barras. No sale en la tienda.",
  },
] as const;

function sinAcento(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[_/]+/g, " ")
    .replace(/\s+/g, " ");
}

function texto(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function tipoInternoDesdeCatalogo(tipo: string): TipoFotoInterna {
  const clave = sinAcento(tipo);
  if (clave === "codigo" || clave === "barra" || clave === "barras") {
    return "barras";
  }
  if (clave === "etiqueta") {
    return "etiqueta";
  }
  if (clave === "empaque" || clave === "caja") {
    return "empaque";
  }
  if (clave === "estante") {
    return "estante";
  }
  return "frente";
}

export function leerTipoFotoInterna(value: unknown): TipoFotoInterna {
  const clave = typeof value === "string" ? sinAcento(value) : "";
  const tipo = TIPO_ALIAS[clave];
  if (!tipo) {
    throw new FichaError("El tipo de la foto interna tiene que ser frente, barras, etiqueta, empaque o caja, o estante");
  }
  return tipo;
}

export function leerOrigenFotoInterna(value: unknown): OrigenFotoInterna {
  const clave = typeof value === "string" ? sinAcento(value) : "";
  const origen = ORIGEN_ALIAS[clave];
  if (!origen) {
    throw new FichaError("El origen tiene que ser conteo, factura o recepcion");
  }
  return origen;
}

function leerUuidOpcional(value: unknown, campo: "conteo" | "factura"): string | null {
  const textoValor = texto(value);
  if (!textoValor) {
    return null;
  }
  if (!UUID.test(textoValor)) {
    throw new FichaError(campo === "conteo" ? "El conteo no es un id válido" : "La factura no es un id válido");
  }
  return textoValor;
}

export function parseFotoInternaMeta(
  input: {
    tipo?: unknown;
    fecha?: unknown;
    origen?: unknown;
    nota?: unknown;
    subidoPor?: unknown;
    conteoId?: unknown;
    facturaId?: unknown;
  },
  actor: string,
  fechaDefault: string
): FotoInternaMeta {
  const tipo = leerTipoFotoInterna(input.tipo);
  const origen = leerOrigenFotoInterna(input.origen);
  const fecha = texto(input.fecha) ?? fechaDefault;
  if (!FECHA.test(fecha)) {
    throw new FichaError("La fecha de la foto tiene que ser YYYY-MM-DD");
  }
  const nota = texto(input.nota);
  if (nota && nota.length > NOTA_MAX) {
    throw new FichaError("La nota pasa de 500 caracteres");
  }
  const subido = texto(input.subidoPor) ?? actor.trim();
  if (!subido) {
    throw new FichaError("Falta quién subió la foto");
  }
  if (subido.length > NOMBRE_MAX) {
    throw new FichaError("El nombre de quién subió la foto pasa de 80 caracteres");
  }
  return {
    tipo,
    fecha,
    origen,
    nota,
    subidoPor: subido,
    conteoId: leerUuidOpcional(input.conteoId, "conteo"),
    facturaId: leerUuidOpcional(input.facturaId, "factura"),
  };
}

export function leerIdsFotoInterna(value: string | null): string[] {
  const partes = (value ?? "")
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
  const ids = Array.from(new Set(partes));
  if (!ids.length) {
    throw new FichaError("Manda productos con los uuids o códigos, separados por coma");
  }
  if (ids.length > FOTOS_INTERNAS_LOTE_MAX) {
    throw new FichaError(`El lote acepta hasta ${FOTOS_INTERNAS_LOTE_MAX} productos`);
  }
  return ids;
}
