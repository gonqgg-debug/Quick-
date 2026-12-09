import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { FichaError } from "@/lib/fichas-shared";
import { todayDayKey } from "@/lib/local-day";
import { pedidoSugerido } from "@/lib/pedidos-compra";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const proveedorId = request.nextUrl.searchParams.get("proveedorId") ?? "";
    if (!proveedorId) {
      throw new FichaError("Manda proveedorId");
    }
    const fecha = request.nextUrl.searchParams.get("fecha") || todayDayKey();
    const lineas = await pedidoSugerido(proveedorId, fecha);
    return NextResponse.json({ proveedorId, fecha, lineas });
  } catch (error) {
    return responderFicha(error, "No pudimos armar el pedido sugerido", "[agent] pedido sugerido");
  }
}
