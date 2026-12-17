import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { cerrarNomina } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const nomina = await cerrarNomina(params.id, rol);
    await registrarCambiosAgente("nomina", params.id, rol, { estado: "borrador" }, { estado: nomina.estado });
    return NextResponse.json({ nomina });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos cerrar la nómina");
  }
}
