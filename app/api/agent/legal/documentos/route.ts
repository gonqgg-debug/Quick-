import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { createLegalDocumento, listLegalDocumentos, parseLegalListQuery } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const documentos = await listLegalDocumentos(parseLegalListQuery(request.nextUrl.searchParams));
    return NextResponse.json({ documentos });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar los documentos");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const documento = await createLegalDocumento(body, archivo);
    await registrarCambiosAgente("legal_documento", documento.id, rol, { id: null }, { id: documento.id, titulo: documento.titulo });
    return NextResponse.json({ documento }, { status: 201 });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar el documento");
  }
}
