import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { PAYROLL_CONFIG_DOC, PAYROLL_DEFAULTS } from "@/lib/payroll-config";
import { getPayrollParametros, rrhhFailure, savePayrollParametros } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET() {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json({
      parametros: await getPayrollParametros(),
      defaults: PAYROLL_DEFAULTS,
      donde: PAYROLL_CONFIG_DOC,
    });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar los parámetros de nómina");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parametros = await savePayrollParametros(body);
    return NextResponse.json({ parametros, donde: PAYROLL_CONFIG_DOC });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar los parámetros");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
