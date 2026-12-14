import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { leerConteo } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const resultado = await leerConteo(params.id);
    return NextResponse.json(resultado);
  } catch (error) {
    return responderFicha(error, "No pudimos leer el conteo", "[agent] conteo");
  }
}
