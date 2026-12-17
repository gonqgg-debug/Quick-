import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { exigirAprobacionSensible } from "@/lib/agent-sensible";
import { responderFicha } from "@/lib/agent-fichas-http";
import { cerrarConteoSesion } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const rol = await requireAgentRol(request, ["rodrigo", "iris"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    if (rol === "iris") {
      const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
      exigirAprobacionSensible(body && typeof body === "object" ? body : {});
    }
    const conteo = await cerrarConteoSesion(params.id, rol);
    return NextResponse.json({ conteo });
  } catch (error) {
    return responderFicha(error, "No pudimos cerrar el conteo", "[agent] cerrar conteo");
  }
}
