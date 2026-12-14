import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { fusionarProductos } from "@/lib/duplicados";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const resultado = await fusionarProductos(decodeURIComponent(params.id), await leerJson(request), rol);
    return NextResponse.json(resultado);
  } catch (error) {
    return responderFicha(error, "No pudimos fusionar los productos", "[agent] fusionar");
  }
}
