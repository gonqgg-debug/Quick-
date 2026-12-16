import { NextRequest, NextResponse } from "next/server";
import { guardarTurnoAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const turno = await guardarTurnoAgente(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ turno });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el turno", "[agent] turno patch");
  }
}
