import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { createEmpleado, listEmpleados, rrhhFailure } from "@/lib/rrhh";
import { parseEstatus } from "@/lib/rrhh-shared";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const params = request.nextUrl.searchParams;
    const result = await listEmpleados({
      q: params.get("q"),
      estatus: parseEstatus(params.get("estatus")),
      tiendaId: params.get("tiendaId"),
    });
    return NextResponse.json(result);
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos cargar los empleados");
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
    const empleado = await createEmpleado(body);
    return NextResponse.json({ empleado }, { status: 201 });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos guardar el empleado");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
