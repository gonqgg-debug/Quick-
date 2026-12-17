import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { registrarPago } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";
import { rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const prestamo = await registrarPago(params.id, body, archivo);
    return NextResponse.json({ prestamo }, { status: 201 });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos registrar el pago");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
