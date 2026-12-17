import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { PAYROLL_CONFIG_DOC, PAYROLL_DEFAULTS } from "@/lib/payroll-config";
import { getPayrollParametros, savePayrollParametros } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    return NextResponse.json({
      parametros: await getPayrollParametros(),
      defaults: PAYROLL_DEFAULTS,
      donde: PAYROLL_CONFIG_DOC,
    });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar los parámetros de nómina");
  }
}

export async function PATCH(request: NextRequest) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const parametros = await savePayrollParametros(body);
    await registrarCambiosAgente("nomina_parametros", "1", rol, { id: 1 }, { id: 1 });
    return NextResponse.json({ parametros, donde: PAYROLL_CONFIG_DOC });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar los parámetros");
  }
}
