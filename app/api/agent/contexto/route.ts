import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { leerContexto } from "@/lib/contexto";
import { AmbiguoError, leerConsultaContexto } from "@/lib/hechos-shared";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const consulta = leerConsultaContexto(request.nextUrl.searchParams);
    const contexto = await leerContexto(consulta);
    return NextResponse.json(contexto);
  } catch (error) {
    if (error instanceof AmbiguoError) {
      return NextResponse.json({ error: error.message, candidatos: error.candidatos }, { status: 409 });
    }
    return responderFicha(error, "No pudimos leer el contexto", "[agent] contexto");
  }
}
