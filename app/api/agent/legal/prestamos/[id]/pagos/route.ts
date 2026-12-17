import { NextRequest, NextResponse } from "next/server";
import { esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { registrarPago } from "@/lib/legal";
import { readJsonOrMultipart } from "@/lib/rrhh-legal-archivos";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const { body, archivo } = await readJsonOrMultipart(request);
    const prestamo = await registrarPago(params.id, body, archivo);
    await registrarCambiosAgente("prestamo_pago", params.id, rol, { saldo: null }, { saldo: prestamo.saldoPendiente });
    return NextResponse.json({ prestamo }, { status: 201 });
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos registrar el pago");
  }
}
