import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { deleteDocumentoEmpleado, loadDocumentoEmpleado, rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string; docId: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const file = await loadDocumentoEmpleado(params.id, params.docId);
    if (!file) {
      return NextResponse.json({ error: "El documento no existe" }, { status: 404 });
    }
    return new NextResponse(Buffer.from(file.bytes), {
      headers: {
        "Content-Type": file.mime,
        "Content-Disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos abrir el documento");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function DELETE(_request: NextRequest, { params }: { params: { id: string; docId: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    await deleteDocumentoEmpleado(params.id, params.docId);
    return NextResponse.json({ ok: true });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos borrar el documento");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
