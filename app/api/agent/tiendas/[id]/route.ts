import { NextRequest, NextResponse } from "next/server";
import { guardarTienda } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function PATCH(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const tienda = await guardarTienda(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ tienda });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar la tienda", "[agent] tienda patch");
  }
}
