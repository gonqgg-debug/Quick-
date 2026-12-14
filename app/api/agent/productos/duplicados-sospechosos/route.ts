import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { listarDuplicadosSospechosos } from "@/lib/duplicados";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const resultado = await listarDuplicadosSospechosos();
    return NextResponse.json(resultado);
  } catch (error) {
    return responderFicha(error, "No pudimos buscar duplicados", "[agent] duplicados");
  }
}
