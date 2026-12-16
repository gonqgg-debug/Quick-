import { NextRequest, NextResponse } from "next/server";
import { guardarTurnoAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const turno = await guardarTurnoAgente(null, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ turno }, { status: 201 });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el turno", "[agent] turno post");
  }
}
