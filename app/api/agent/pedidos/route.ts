import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { crearPedido, listarPedidos } from "@/lib/pedidos-compra";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const pedidos = await listarPedidos({
      proveedorId: request.nextUrl.searchParams.get("proveedorId") ?? "",
      estado: request.nextUrl.searchParams.get("estado") ?? "",
    });
    return NextResponse.json({ pedidos });
  } catch (error) {
    return responderFicha(error, "No pudimos leer los pedidos", "[agent] pedidos");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const pedido = await crearPedido(await leerJson(request), rol);
    return NextResponse.json({ pedido }, { status: 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el pedido", "[agent] pedido");
  }
}
