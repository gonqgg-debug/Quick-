import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { cerrarConteoSesion } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const conteo = await cerrarConteoSesion(params.id, rol);
    return NextResponse.json({ conteo });
  } catch (error) {
    return responderFicha(error, "No pudimos cerrar el conteo", "[agent] cerrar conteo");
  }
}
