import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { createLegalDocumento, listLegalDocumentos, parseLegalListQuery } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";
import { rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const documentos = await listLegalDocumentos(parseLegalListQuery(request.nextUrl.searchParams));
    return NextResponse.json({ documentos });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar los documentos");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const documento = await createLegalDocumento(body, archivo);
    return NextResponse.json({ documento }, { status: 201 });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar el documento");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
