import { NextRequest, NextResponse } from "next/server";
import { guardarUsuario } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const usuario = await guardarUsuario(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ usuario });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el usuario", "[agent] usuario patch");
  }
}
