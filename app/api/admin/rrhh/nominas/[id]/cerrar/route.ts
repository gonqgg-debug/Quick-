import { NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { cerrarNomina, rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function POST(_request: Request, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const nomina = await cerrarNomina(params.id, auth.email ?? null);
    return NextResponse.json({ nomina });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cerrar la nómina");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
