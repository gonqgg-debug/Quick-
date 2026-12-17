import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { ajustarNomina, getNomina } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    return NextResponse.json({ nomina: await getNomina(params.id) });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cargar la nómina");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const body = (await request.json()) as Record<string, unknown>;
    const nomina = await ajustarNomina(params.id, body);
    await registrarCambiosAgente("nomina", params.id, rol, { estado: "borrador" }, { estado: nomina.estado, lineas: nomina.lineas.length });
    return NextResponse.json({ nomina });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos guardar los ajustes");
  }
}
