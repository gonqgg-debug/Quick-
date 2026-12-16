import { NextRequest, NextResponse } from "next/server";
import { corregirMovimientoAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const movimiento = await corregirMovimientoAgente(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ movimiento });
  } catch (error) {
    return responderEscritura(error, "No pudimos corregir el movimiento", "[agent] movimiento patch");
  }
}
