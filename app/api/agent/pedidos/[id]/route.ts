import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { actualizarPedido, leerPedido } from "@/lib/pedidos-compra";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json({ pedido: await leerPedido(params.id) });
  } catch (error) {
    return responderFicha(error, "No pudimos leer el pedido", "[agent] pedido");
  }
}

export async function PATCH(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const pedido = await actualizarPedido(params.id, await leerJson(request), rol);
    return NextResponse.json({ pedido });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el pedido", "[agent] patch pedido");
  }
}
