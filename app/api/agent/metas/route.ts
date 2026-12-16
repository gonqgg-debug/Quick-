import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";
import { guardarMetaMes } from "@/lib/agent-escritura";
import { loadAgentMetaFecha, loadAgentMetaMes, parseAgentMetaQuery } from "@/lib/agent-metas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  const parsed = parseAgentMetaQuery(request.nextUrl.searchParams);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.error }, { status: 400 });
  }
  try {
    const body = parsed.kind === "fecha" ? await loadAgentMetaFecha(parsed.fecha) : await loadAgentMetaMes(parsed.mes);
    return NextResponse.json(body, { headers: { "Cache-Control": "private, no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No pudimos leer la meta del día";
    console.error("[agent] metas", error);
    const status = message.includes("no es válido") ? 400 : 500;
    return NextResponse.json({ error: status === 400 ? message : "No pudimos leer la meta del día" }, { status });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    if (!auth.body.mes) {
      auth.body.mes = request.nextUrl.searchParams.get("mes");
    }
    const guardada = await guardarMetaMes(auth.body, auth.rol, auth.aprobacion!);
    const reporte = await loadAgentMetaMes(guardada.mes);
    return NextResponse.json({ ...guardada, reporte });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar la meta", "[agent] metas patch");
  }
}
