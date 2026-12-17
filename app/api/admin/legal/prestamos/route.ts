import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { createPrestamo, listPrestamos } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";
import { rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json(await listPrestamos());
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar los préstamos");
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
    const prestamo = await createPrestamo(body, archivo);
    return NextResponse.json({ prestamo }, { status: 201 });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos registrar el préstamo");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
