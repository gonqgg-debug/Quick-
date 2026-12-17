import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { deleteLegalDocumento, loadLegalDocumentoArchivo, updateLegalDocumento } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";
import { rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const file = await loadLegalDocumentoArchivo(params.id);
    if (!file) {
      return NextResponse.json({ error: "Este documento no tiene archivo" }, { status: 404 });
    }
    return new NextResponse(Buffer.from(file.bytes), {
      headers: {
        "Content-Type": file.mime,
        "Content-Disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos abrir el archivo");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const documento = await updateLegalDocumento(params.id, body, archivo);
    return NextResponse.json({ documento });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar el documento");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    await deleteLegalDocumento(params.id);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos borrar el documento");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
