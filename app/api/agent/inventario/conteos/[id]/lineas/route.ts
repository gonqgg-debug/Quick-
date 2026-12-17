import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { agregarLineaConteo } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const rol = await requireAgentRol(request, ["rodrigo", "iris"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const linea = await agregarLineaConteo(params.id, await leerJson(request), rol);
    return NextResponse.json({ linea }, { status: 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar la línea del conteo", "[agent] conteo linea");
  }
}
