import { FichaError } from "@/lib/fichas-shared";
import { isUuid } from "@/lib/facturas-shared";

export const HECHOS_NEGOCIO_SUJETOS = ["producto", "proveedor", "general"] as const;
export const HECHOS_NEGOCIO_TEXTO_MAX = 500;
export const HECHOS_NEGOCIO_ESCRIBEN = ["rodrigo", "phillip", "iris", "troy"] as const;

export type SujetoHechoNegocio = (typeof HECHOS_NEGOCIO_SUJETOS)[number];

export type HechoNegocio = {
  id: string;
  sujetoTipo: SujetoHechoNegocio;
  sujetoId: string | null;
  texto: string;
  actor: string;
  activo: boolean;
  creadoEn: string;
  actualizadoEn: string;
};

export const HECHOS_NEGOCIO_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/hechos-negocio?producto=&proveedor=&sujetoTipo=&q=&activo=",
    describe:
      "Reglas operativas vigentes, distintas de la tabla hechos (alias, ligue, pregunta, conteo, recepción, fusión). producto o proveedor filtran el sujeto por id. sujetoTipo (general, producto o proveedor) filtra el tipo. q busca en el texto, sin distinguir mayúsculas. activo=false incluye las dadas de baja. Cualquier token de agente lee.",
  },
  {
    method: "POST",
    path: "/api/agent/hechos-negocio",
    describe:
      "Rodrigo, Phillip, Iris o Troy anotan un hecho de negocio. JSON: texto, sujetoTipo (producto, proveedor o general) y sujetoId si no es general. No mueve stock ni aprueba pedidos. Queda el historial. actor sale del token.",
  },
  {
    method: "PATCH",
    path: "/api/agent/hechos-negocio/{id}",
    describe: "Corrige el texto de un hecho de negocio. Rodrigo, Phillip, Iris o Troy. Queda el historial.",
  },
  {
    method: "DELETE",
    path: "/api/agent/hechos-negocio/{id}",
    describe: "Da de baja el hecho (activo=false). No lo borra. Rodrigo, Phillip, Iris o Troy. Queda el historial.",
  },
] as const;

function texto(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

export function recortarHechoNegocio(value: string): string {
  const limpio = value.trim().replace(/\s+/g, " ");
  if (limpio.length <= HECHOS_NEGOCIO_TEXTO_MAX) {
    return limpio;
  }
  return `${limpio.slice(0, HECHOS_NEGOCIO_TEXTO_MAX - 1)}…`;
}

export function leerSujetoHechoNegocio(value: unknown): SujetoHechoNegocio {
  const tipo = typeof value === "string" ? value.trim() : "";
  if ((HECHOS_NEGOCIO_SUJETOS as readonly string[]).includes(tipo)) {
    return tipo as SujetoHechoNegocio;
  }
  throw new FichaError("El sujeto tiene que ser producto, proveedor o general");
}

export function leerAltaHechoNegocio(body: Record<string, unknown>): {
  sujetoTipo: SujetoHechoNegocio;
  sujetoId: string | null;
  texto: string;
} {
  const sujetoTipo = leerSujetoHechoNegocio(body.sujetoTipo ?? body.sujeto);
  const sujetoIdRaw = texto(body.sujetoId);
  if (sujetoTipo === "general") {
    if (sujetoIdRaw) {
      throw new FichaError("Un hecho general no lleva sujetoId");
    }
  } else if (!sujetoIdRaw || !isUuid(sujetoIdRaw)) {
    throw new FichaError("Manda el sujetoId (UUID del producto o del proveedor)");
  }
  const raw = texto(body.texto);
  if (!raw || raw.length < 3) {
    throw new FichaError("El texto tiene que tener al menos 3 caracteres");
  }
  return {
    sujetoTipo,
    sujetoId: sujetoTipo === "general" ? null : sujetoIdRaw,
    texto: recortarHechoNegocio(raw),
  };
}
