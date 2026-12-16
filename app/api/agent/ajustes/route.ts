import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { guardarAjustes, leerAjustes } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json(await leerAjustes());
  } catch (error) {
    return responderEscritura(error, "No pudimos leer los ajustes", "[agent] ajustes");
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json(await guardarAjustes(auth.body, auth.rol, auth.aprobacion!));
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar los ajustes", "[agent] ajustes patch");
  }
}
