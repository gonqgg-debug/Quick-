import { NextRequest, NextResponse } from "next/server";
import { adminGreetingName, requireAdminApi } from "@/lib/admin-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { aprobarPedido } from "@/lib/pedidos-compra";

export const dynamic = "force-dynamic";

export async function POST(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const pedido = await aprobarPedido(params.id, adminGreetingName(auth));
    return NextResponse.json({ pedido });
  } catch (error) {
    return responderFicha(error, "No pudimos aprobar el pedido", "[admin] aprobar pedido");
  }
}
