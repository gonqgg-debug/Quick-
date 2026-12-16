import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { listarHistorial } from "@/lib/agent-escritura";
import { responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const params = request.nextUrl.searchParams;
    const cambios = await listarHistorial({
      entidad: params.get("entidad"),
      entidadId: params.get("entidadId") || params.get("id"),
    });
    return NextResponse.json({ cambios });
  } catch (error) {
    return responderEscritura(error, "No pudimos leer el historial", "[agent] historial");
  }
}
