import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { createPrestamo, listPrestamos } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    return NextResponse.json(await listPrestamos());
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar los préstamos");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const prestamo = await createPrestamo(body, archivo);
    await registrarCambiosAgente("prestamo", prestamo.id, rol, { id: null }, { id: prestamo.id, acreedor: prestamo.acreedor });
    return NextResponse.json({ prestamo }, { status: 201 });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos registrar el préstamo");
  }
}
