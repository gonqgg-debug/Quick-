import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { crearNomina, listNominas, rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json({ nominas: await listNominas() });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar las nóminas");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function POST(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const nomina = await crearNomina(body, auth.email ?? null);
    return NextResponse.json({ nomina }, { status: 201 });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos calcular la nómina");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
