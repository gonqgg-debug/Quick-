import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { actualizarContacto, borrarContacto } from "@/lib/fichas";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; contactoId: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const contacto = await actualizarContacto(params.id, params.contactoId, await leerJson(request), rol);
    return NextResponse.json({ contacto });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el contacto", "[agent] patch contacto");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    await borrarContacto(params.id, params.contactoId, rol);
    return NextResponse.json({ borrado: true });
  } catch (error) {
    return responderFicha(error, "No pudimos quitar el contacto", "[agent] delete contacto");
  }
}
