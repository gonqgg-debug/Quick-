import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol, type AgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { exigirAprobacionSensible, type AprobacionSensible } from "@/lib/agent-sensible";
import { FichaError } from "@/lib/fichas-shared";

export async function escrituraRodrigo(
  request: NextRequest,
  opciones: { sensible: boolean }
): Promise<{ rol: AgentRol; body: Record<string, unknown>; aprobacion: AprobacionSensible | null } | NextResponse> {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  let body: Record<string, unknown> = {};
  if (request.method !== "GET") {
    try {
      body = await leerJson(request);
    } catch (error) {
      if (error instanceof FichaError) {
        return NextResponse.json({ error: error.message }, { status: error.status });
      }
      return NextResponse.json({ error: "El cuerpo tiene que ser un JSON" }, { status: 400 });
    }
  }
  if (opciones.sensible) {
    try {
      const aprobacion = exigirAprobacionSensible(body);
      return { rol, body, aprobacion };
    } catch (error) {
      return responderFicha(error, "Esta escritura es sensible", "[agent] sensible");
    }
  }
  return { rol, body, aprobacion: null };
}

export function responderEscritura(error: unknown, fallback: string, log: string): NextResponse {
  return responderFicha(error, fallback, log);
}
