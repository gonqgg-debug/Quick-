import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { actualizarFichaProducto, leerFichaProducto } from "@/lib/fichas";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json({ producto: await leerFichaProducto(decodeURIComponent(params.id)) });
  } catch (error) {
    return responderFicha(error, "No pudimos leer el producto", "[agent] ficha producto");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const producto = await actualizarFichaProducto(decodeURIComponent(params.id), await leerJson(request), rol);
    return NextResponse.json({ producto });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el producto", "[agent] patch producto");
  }
}
