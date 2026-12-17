import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol, type AgentRol } from "@/lib/agent-auth";
import { HECHOS_NEGOCIO_ESCRIBEN } from "@/lib/hechos-negocio-shared";
import { responderFicha } from "@/lib/agent-fichas-http";
import { rrhhFailure } from "@/lib/rrhh";

export function esRol(value: AgentRol | NextResponse): value is AgentRol {
  return typeof value === "string";
}

export async function requireRodrigo(request: NextRequest): Promise<AgentRol | NextResponse> {
  return requireAgentRol(request, ["rodrigo"]);
}

export async function requireCatalogoEscritura(request: NextRequest): Promise<AgentRol | NextResponse> {
  return requireAgentRol(request, ["rodrigo", "phillip"]);
}

export async function requireHechoEscritura(request: NextRequest): Promise<AgentRol | NextResponse> {
  return requireAgentRol(request, HECHOS_NEGOCIO_ESCRIBEN as unknown as AgentRol[]);
}

export async function requireLecturaAgente(request: NextRequest): Promise<NextResponse | null> {
  return requireAgentApi(request);
}

export function responderArea(error: unknown, fallback: string, log: string): NextResponse {
  return responderFicha(error, fallback, log);
}

export function responderRrhhAgente(error: unknown, fallback: string): NextResponse {
  const failure = rrhhFailure(error, fallback);
  return NextResponse.json({ error: failure.error }, { status: failure.status });
}

export function archivoResponse(file: { bytes: Uint8Array; mime: string; filename: string }): NextResponse {
  return new NextResponse(Buffer.from(file.bytes), {
    headers: {
      "Content-Type": file.mime,
      "Content-Disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
      "Cache-Control": "private, no-store",
    },
  });
}
