import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { listarExistencias } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const params = request.nextUrl.searchParams;
    const existencias = await listarExistencias({
      q: params.get("q") ?? "",
      proveedorId: params.get("proveedorId") ?? "",
      bajoMinimo: params.get("bajoMinimo") === "true",
    });
    return NextResponse.json({ existencias });
  } catch (error) {
    return responderFicha(error, "No pudimos leer las existencias", "[agent] existencias");
  }
}
