import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { listarMovimientos, registrarMovimientoManual } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const params = request.nextUrl.searchParams;
    const { movimientos, nextCursor } = await listarMovimientos({
      productoId: params.get("producto") || params.get("productoId") || "",
      desde: params.get("desde") ?? "",
      hasta: params.get("hasta") ?? "",
      tipo: params.get("tipo") ?? "",
      cursor: params.get("cursor"),
      limit: params.get("limit"),
    });
    return NextResponse.json({ movimientos, nextCursor });
  } catch (error) {
    return responderFicha(error, "No pudimos leer los movimientos", "[agent] movimientos");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const movimiento = await registrarMovimientoManual(await leerJson(request), rol);
    return NextResponse.json({ movimiento }, { status: movimiento.estado === "igual" ? 200 : 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el movimiento", "[agent] movimiento");
  }
}
