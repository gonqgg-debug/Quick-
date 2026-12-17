import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { addDocumentoEmpleado, listDocumentosEmpleado, rrhhFailure } from "@/lib/rrhh";
import { extensionForCaptura } from "@/lib/compra-fiscal";
import { CAPTURA_MAX_BYTES } from "@/lib/compra-fiscal";
import { parseArchivoBytes } from "@/lib/rrhh-legal-archivos";
import { RrhhError } from "@/lib/rrhh-shared";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json({ documentos: await listDocumentosEmpleado(params.id) });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar los documentos");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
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
    return NextResponse.json({ documento }, { status: 201 });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar el documento");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
