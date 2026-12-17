import { NextRequest, NextResponse } from "next/server";
import { archivoResponse, esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { loadPrestamoArchivo, updatePrestamo } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const file = await loadPrestamoArchivo(params.id);
    if (!file) {
      return NextResponse.json({ error: "Este préstamo no tiene contrato adjunto" }, { status: 404 });
    }
    return archivoResponse(file);
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos abrir el contrato");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const prestamo = await updatePrestamo(params.id, body, archivo);
    await registrarCambiosAgente("prestamo", params.id, rol, { id: params.id }, { id: prestamo.id, saldo: prestamo.saldoPendiente });
    return NextResponse.json({ prestamo });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar el préstamo");
  }
}
