import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { CAPTURA_MAX_BYTES, extensionForCaptura } from "@/lib/compra-fiscal";
import { parseArchivoBytes } from "@/lib/rrhh-legal-archivos";
import { addDocumentoEmpleado, listDocumentosEmpleado } from "@/lib/rrhh";
import { RrhhError } from "@/lib/rrhh-shared";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    return NextResponse.json({ documentos: await listDocumentosEmpleado(params.id) });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar los documentos");
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const form = await request.formData();
    const file = form.get("archivo");
    if (!(file instanceof File) || file.size === 0) {
      return NextResponse.json({ error: "Adjunta un PDF o una imagen" }, { status: 400 });
    }
    if (file.size > CAPTURA_MAX_BYTES) {
      throw new RrhhError("El archivo no puede pasar de 4 MB");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    const { mime } = parseArchivoBytes(bytes);
    const documento = await addDocumentoEmpleado({
      empleadoId: params.id,
      tipo: typeof form.get("tipo") === "string" ? String(form.get("tipo")) : "otro",
      nota: typeof form.get("nota") === "string" ? String(form.get("nota")) : null,
      fecha: typeof form.get("fecha") === "string" ? String(form.get("fecha")) : null,
      bytes,
      mime,
      filename: (file.name || `archivo.${extensionForCaptura(mime)}`).slice(0, 180),
    });
    await registrarCambiosAgente("empleado_documento", documento.id, rol, { id: null }, { id: documento.id, tipo: documento.tipo });
    return NextResponse.json({ documento }, { status: 201 });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar el documento");
  }
}
