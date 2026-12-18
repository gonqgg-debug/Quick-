import { normalizarDescripcion } from "@/lib/facturas-shared";
import { FichaError } from "@/lib/fichas-shared";

export const HECHOS_SUJETOS = ["producto", "proveedor"] as const;
export const HECHOS_TIPOS = ["alias", "ligue", "pregunta", "conteo", "recepcion", "fusion"] as const;
export const HECHOS_LIMITE = 30;
export const CONTEXTO_MOVIMIENTOS = 20;
export const TEXTO_MAX = 500;

export type SujetoHecho = (typeof HECHOS_SUJETOS)[number];
export type TipoHecho = (typeof HECHOS_TIPOS)[number];

export type ConsultaContexto = {
  producto: string | null;
  proveedor: string | null;
  texto: string | null;
};

export type CandidatoContexto = {
  id: string;
  nombre: string;
  codigoOdoo: string | null;
};

export class AmbiguoError extends FichaError {
  candidatos: CandidatoContexto[];

  constructor(candidatos: CandidatoContexto[], sujeto: "producto" | "proveedor" = "producto") {
    super(sujeto === "proveedor" ? "Hay más de un proveedor para esa clave" : "Hay más de un producto para esa clave", 409);
    this.name = "AmbiguoError";
    this.candidatos = candidatos;
  }
}

export const HECHOS_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/contexto?producto=&proveedor=&texto=",
    describe:
      "Junta ficha, existencia, últimos movimientos, edad del último conteo, proveedores con presentación y alias, fotos internas (sin bytes), preguntas abiertas de esa línea y los hechos ya decididos de ese producto. Manda producto (id, código de Odoo o barras), o proveedor (id o nombre) solo, o proveedor más el texto de la línea. El bloque proveedor trae notas completas (máximo 8000, sin recortar), calendario (días, canalPedido como lista, pedidoMinimoMonto en RD$ y pedidoMinimoCajas) y contactos sin teléfono. Si el proveedor no existe responde 404; si el nombre es ambiguo, 409 con 'Hay más de un proveedor para esa clave'. Si existe y no hay alias, producto sale null, las preguntas de esa descripción y solo los hechos de esa línea, no los de todo el proveedor. velocidadDiaria sale aunque no haya máximo; sin máximo, cajas y unidades cubren 7 días de venta. El texto de un hecho de más de 500 caracteres termina en …. No mueve stock, no aprueba pedidos y no trae teléfonos ni chats. Cada bloque dice de qué tabla sale. El bloque proveedor también trae catalogoExterno (ítems activos y archivos, sin bytes) y hechosNegocio vigentes; con texto busca coincidencias en el catálogo externo. El producto trae hechosNegocio vigentes. Esos hechos de negocio no se mezclan con la tabla hechos.",
  },
] as const;

function texto(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function recortarHecho(value: string, max: number): string {
  const limpio = value.trim().replace(/\s+/g, " ");
  if (limpio.length <= max) {
    return limpio;
  }
  return `${limpio.slice(0, Math.max(1, max - 1))}…`;
}

function frase(value: string): string {
  return recortarHecho(value, TEXTO_MAX);
}

export function fraseAlias(descripcionNorm: string): string {
  return frase(`La descripción "${recortarHecho(descripcionNorm, 120)}" de este proveedor es este producto`);
}

export function fraseLigue(numeroLinea: number, descripcion: string | null): string {
  const extra = descripcion?.trim() ? ` (${recortarHecho(descripcion, 80)})` : "";
  return frase(`La línea ${numeroLinea} quedó ligada a este producto${extra}`);
}

export function frasePregunta(pregunta: string, respuesta: string): string {
  return frase(`Pregunta: ${recortarHecho(pregunta, 180)}. Respuesta: ${recortarHecho(respuesta, 180)}`);
}

export function fraseConteo(contada: number, diferencia: number): string {
  return frase(`Conteo: ${contada} unidades (diferencia ${diferencia})`);
}

export function fraseRecepcion(unidades: number): string {
  return frase(`Recepción: ${unidades} unidades`);
}

export function fraseFusion(duplicados: readonly string[]): string {
  return frase(`Absorbió ${duplicados.join(", ")}. Los códigos de Odoo siguen como alias.`);
}

/** Número de línea citado en el texto («Línea 5: …»), o null si no hay. */
export function lineaEnPregunta(pregunta: string): number | null {
  const match = pregunta.match(/\bl[ií]nea\s+(\d+)\b/i);
  if (!match) {
    return null;
  }
  const numero = Number(match[1]);
  return Number.isInteger(numero) && numero >= 1 ? numero : null;
}

export function numeroLineaDePregunta(lineaNumero: number | null | undefined, pregunta: string): number | null {
  if (lineaNumero != null && Number.isInteger(lineaNumero) && lineaNumero >= 1) {
    return lineaNumero;
  }
  return lineaEnPregunta(pregunta);
}

/** Si el texto de búsqueda y la descripción o pregunta hablan de la misma línea. */
export function coincideTextoLinea(busqueda: string, candidato: string | null | undefined): boolean {
  const a = normalizarDescripcion(busqueda);
  const b = normalizarDescripcion(candidato ?? null);
  if (!a || !b) {
    return false;
  }
  return a === b || b.includes(a) || a.includes(b);
}

export function leerConsultaContexto(params: { get(name: string): string | null }): ConsultaContexto {
  const producto = texto(params.get("producto"));
  const proveedor = texto(params.get("proveedor"));
  const linea = texto(params.get("texto"));
  if (!producto && !proveedor) {
    throw new FichaError("Manda producto o proveedor");
  }
  return { producto, proveedor, texto: linea };
}
