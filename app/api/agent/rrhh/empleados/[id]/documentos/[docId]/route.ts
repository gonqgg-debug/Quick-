import { NextRequest, NextResponse } from "next/server";
import { archivoResponse, esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { deleteDocumentoEmpleado, loadDocumentoEmpleado } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; docId: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const file = await loadDocumentoEmpleado(params.id, params.docId);
    if (!file) {
      return NextResponse.json({ error: "El documento no existe" }, { status: 404 });
    }
    return archivoResponse(file);
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos abrir el documento");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    await deleteDocumentoEmpleado(params.id, params.docId);
    await registrarCambiosAgente("empleado_documento", params.docId, rol, { id: params.docId }, { id: null });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos borrar el documento");
  }
}
