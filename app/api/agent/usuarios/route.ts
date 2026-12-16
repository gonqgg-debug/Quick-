import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { guardarUsuario, listarUsuarios } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json({ usuarios: await listarUsuarios() });
  } catch (error) {
    return responderEscritura(error, "No pudimos leer los usuarios", "[agent] usuarios");
  }
}

export async function POST(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const usuario = await guardarUsuario(null, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ usuario }, { status: 201 });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el usuario", "[agent] usuarios post");
  }
}
