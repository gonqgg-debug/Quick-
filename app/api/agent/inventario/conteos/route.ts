import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { abrirConteo } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const body = await request.json().catch(() => ({}));
    const notas = body && typeof body === "object" && !Array.isArray(body) && typeof (body as { notas?: unknown }).notas === "string" ? (body as { notas: string }).notas : null;
    const conteo = await abrirConteo(rol, notas);
    return NextResponse.json({ conteo }, { status: 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos abrir el conteo", "[agent] conteo");
  }
}
