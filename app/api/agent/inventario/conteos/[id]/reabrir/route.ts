import { NextRequest, NextResponse } from "next/server";
import { reabrirConteoAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const conteo = await reabrirConteoAgente(params.id, auth.rol, auth.aprobacion!);
    return NextResponse.json({ conteo });
  } catch (error) {
    return responderEscritura(error, "No pudimos reabrir el conteo", "[agent] reabrir conteo");
  }
}
