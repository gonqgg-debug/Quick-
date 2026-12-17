import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { getEmpleado, rrhhFailure, updateEmpleado } from "@/lib/rrhh";
import { liquidacionDe } from "@/lib/rrhh-shared";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const result = await getEmpleado(params.id);
    return NextResponse.json({
      ...result,
      liquidacion: liquidacionDe(result.empleado, result.parametros),
    });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar el empleado");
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
    const empleado = await updateEmpleado(params.id, body);
    return NextResponse.json({ empleado });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar el empleado");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
