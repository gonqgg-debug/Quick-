import { NextRequest, NextResponse } from "next/server";
import { revertirCambio } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const cambio = await revertirCambio(params.id, auth.rol, auth.aprobacion!);
    return NextResponse.json({ cambio });
  } catch (error) {
    return responderEscritura(error, "No pudimos revertir el cambio", "[agent] revertir");
  }
}
