import { NextRequest, NextResponse } from "next/server";
import { esRol, requireHechoEscritura, responderArea } from "@/lib/agent-areas-http";
import { leerJson } from "@/lib/agent-fichas-http";
import { actualizarHechoNegocio, darDeBajaHechoNegocio } from "@/lib/hechos-negocio";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireHechoEscritura(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const hecho = await actualizarHechoNegocio(params.id, await leerJson(request), rol);
    return NextResponse.json({ hecho });
  } catch (error) {
    return responderArea(error, "No pudimos actualizar el hecho de negocio", "[agent] hechos negocio patch");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await requireHechoEscritura(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const hecho = await darDeBajaHechoNegocio(params.id, rol);
    return NextResponse.json({ hecho });
  } catch (error) {
    return responderArea(error, "No pudimos dar de baja el hecho de negocio", "[agent] hechos negocio delete");
  }
}
