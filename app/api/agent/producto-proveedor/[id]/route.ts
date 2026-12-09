import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { actualizarRelacion, borrarRelacion } from "@/lib/fichas";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const relacion = await actualizarRelacion(params.id, await leerJson(request), rol);
    return NextResponse.json({ relacion });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar la relación", "[agent] patch producto-proveedor");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    await borrarRelacion(params.id, rol);
    return NextResponse.json({ borrada: true });
  } catch (error) {
    return responderFicha(error, "No pudimos quitar la relación", "[agent] delete producto-proveedor");
  }
}
