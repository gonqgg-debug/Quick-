import { NextRequest, NextResponse } from "next/server";
import { actualizarPresupuesto, borrarPresupuesto } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const presupuesto = await actualizarPresupuesto(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ presupuesto });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el presupuesto", "[agent] presupuesto patch");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    await borrarPresupuesto(params.id, auth.rol, auth.aprobacion!);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return responderEscritura(error, "No pudimos borrar el presupuesto", "[agent] presupuesto delete");
  }
}
