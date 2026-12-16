import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { guardarTienda, listarTiendas } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json({ tiendas: await listarTiendas() });
  } catch (error) {
    return responderEscritura(error, "No pudimos leer las tiendas", "[agent] tiendas");
  }
}

export async function POST(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const tienda = await guardarTienda(null, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ tienda }, { status: 201 });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar la tienda", "[agent] tiendas post");
  }
}
