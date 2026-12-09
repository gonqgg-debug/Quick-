import { NextRequest, NextResponse } from "next/server";
import { agentRolFromRequest, requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { actualizarProveedorFicha, leerProveedorFicha } from "@/lib/fichas";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const rol = (await agentRolFromRequest(request)) ?? "lectura";
    const proveedor = await leerProveedorFicha(params.id, rol);
    return NextResponse.json({ proveedor });
  } catch (error) {
    return responderFicha(error, "No pudimos leer el proveedor", "[agent] proveedor");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const proveedor = await actualizarProveedorFicha(params.id, await leerJson(request), rol);
    return NextResponse.json({ proveedor });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el proveedor", "[agent] patch proveedor");
  }
}
