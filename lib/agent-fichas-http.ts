import { NextRequest, NextResponse } from "next/server";
import { esEsquemaPendiente, FichaError } from "@/lib/fichas-shared";

export async function leerJson(request: NextRequest): Promise<Record<string, unknown>> {
  const body = await request.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    throw new FichaError("El cuerpo tiene que ser un JSON");
  }
  return body as Record<string, unknown>;
}

export function responderFicha(error: unknown, fallback: string, log: string): NextResponse {
  if (error instanceof FichaError) {
    return NextResponse.json({ error: error.message }, { status: error.status });
  }
  const message = error instanceof Error ? error.message : "";
  if (esEsquemaPendiente(error) || /does not exist|schema cache/i.test(message)) {
    return NextResponse.json({ error: "Falta aplicar la migración de fichas e inventario." }, { status: 500 });
  }
  if (message.startsWith("No encontramos")) {
    return NextResponse.json({ error: message }, { status: 404 });
  }
  if (message.startsWith("Solo ") || message.startsWith("El ") || message.startsWith("La ") || message.startsWith("Las ") || message.startsWith("Manda ") || message.startsWith("Un ")) {
    return NextResponse.json({ error: message }, { status: 400 });
  }
  console.error(log, error);
  return NextResponse.json({ error: fallback }, { status: 500 });
}
