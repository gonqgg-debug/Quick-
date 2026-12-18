import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { borrarFotoLineaConteo } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function DELETE(request: NextRequest, { params }: { params: { id: string; lineaId: string } }) {
  const rol = await requireAgentRol(request, ["rodrigo", "iris"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const resultado = await borrarFotoLineaConteo(params.id, params.lineaId);
    return NextResponse.json(resultado);
  } catch (error) {
    return responderFicha(error, "No pudimos borrar la foto del conteo", "[agent] borrar foto conteo");
  }
}
