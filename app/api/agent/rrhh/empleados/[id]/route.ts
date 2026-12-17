import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { getEmpleado, updateEmpleado } from "@/lib/rrhh";
import { liquidacionDe } from "@/lib/rrhh-shared";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const result = await getEmpleado(params.id);
    return NextResponse.json({
      ...result,
      liquidacion: liquidacionDe(result.empleado, result.parametros),
    });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar el empleado");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const empleado = await updateEmpleado(params.id, body);
    await registrarCambiosAgente("empleado", params.id, rol, { id: params.id }, { id: empleado.id, estatus: empleado.estatus });
    return NextResponse.json({ empleado });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar el empleado");
  }
}
