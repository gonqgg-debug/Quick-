import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { listarPendientesRecepcion } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const pendientes = await listarPendientesRecepcion();
    return NextResponse.json({ pendientes });
  } catch (error) {
    return responderFicha(error, "No pudimos leer las líneas pendientes", "[agent] pendientes inventario");
  }
}
