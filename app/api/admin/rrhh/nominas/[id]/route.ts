import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { ajustarNomina, getNomina, rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json({ nomina: await getNomina(params.id) });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar la nómina");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const nomina = await ajustarNomina(params.id, body);
    return NextResponse.json({ nomina });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar los ajustes");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
