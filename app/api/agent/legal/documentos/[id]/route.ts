import { NextRequest, NextResponse } from "next/server";
import { archivoResponse, esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { deleteLegalDocumento, loadLegalDocumentoArchivo, updateLegalDocumento } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const file = await loadLegalDocumentoArchivo(params.id);
    if (!file) {
      return NextResponse.json({ error: "Este documento no tiene archivo" }, { status: 404 });
    }
    return archivoResponse(file);
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos abrir el archivo");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const documento = await updateLegalDocumento(params.id, body, archivo);
    await registrarCambiosAgente("legal_documento", params.id, rol, { id: params.id }, { id: documento.id, titulo: documento.titulo });
    return NextResponse.json({ documento });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar el documento");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    await deleteLegalDocumento(params.id);
    await registrarCambiosAgente("legal_documento", params.id, rol, { id: params.id }, { id: null });
    return NextResponse.json({ ok: true });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos borrar el documento");
  }
}
