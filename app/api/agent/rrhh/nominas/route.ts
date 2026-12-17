import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { crearNomina, listNominas } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    return NextResponse.json({ nominas: await listNominas() });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar las nóminas");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const nomina = await crearNomina(body, rol);
    await registrarCambiosAgente("nomina", nomina.id, rol, { id: null }, { id: nomina.id, estado: nomina.estado });
    return NextResponse.json({ nomina }, { status: 201 });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos calcular la nómina");
  }
}
