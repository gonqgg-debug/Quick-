import { NextRequest, NextResponse } from "next/server";
import { actualizarNivelesAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: false });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const items = await actualizarNivelesAgente(auth.body, auth.rol);
    return NextResponse.json({ items });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar los mínimos y máximos", "[agent] niveles");
  }
}
