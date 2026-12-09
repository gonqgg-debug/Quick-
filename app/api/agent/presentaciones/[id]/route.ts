import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { actualizarPresentacion, borrarPresentacion } from "@/lib/factura-catalogo";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const presentacion = await actualizarPresentacion(params.id, await leerJson(request), rol);
    return NextResponse.json({ presentacion });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar la presentación", "[agent] patch presentacion");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    await borrarPresentacion(params.id, rol);
    return NextResponse.json({ borrada: true });
  } catch (error) {
    return responderFicha(error, "No pudimos quitar la presentación", "[agent] delete presentacion");
  }
}
