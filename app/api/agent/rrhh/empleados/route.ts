import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { createEmpleado, listEmpleados } from "@/lib/rrhh";
import { parseEstatus } from "@/lib/rrhh-shared";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const params = request.nextUrl.searchParams;
    return NextResponse.json(
      await listEmpleados({
        q: params.get("q"),
        estatus: parseEstatus(params.get("estatus")),
        tiendaId: params.get("tiendaId"),
      })
    );
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar los empleados");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const empleado = await createEmpleado(body);
    await registrarCambiosAgente("empleado", empleado.id, rol, { id: null }, { id: empleado.id, nombre: empleado.nombreCompleto });
    return NextResponse.json({ empleado }, { status: 201 });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar el empleado");
  }
}
