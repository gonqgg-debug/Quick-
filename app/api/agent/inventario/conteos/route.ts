import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { leerInstante, leerLineasConteo } from "@/lib/fichas-shared";
import { abrirConteo, guardarLineasConteo, listarConteos, previsualizarConteo } from "@/lib/inventario";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const conteos = await listarConteos(request.nextUrl.searchParams.get("estado"));
    return NextResponse.json({ conteos });
  } catch (error) {
    return responderFicha(error, "No pudimos leer los conteos", "[agent] conteos");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo", "iris"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const body = await request.json().catch(() => ({}));
    const record = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    const notas = typeof record.notas === "string" ? record.notas : null;
    const contadoEn = leerInstante(record.contadoEn ?? record.fecha);
    const lineas = leerLineasConteo(record.lineas);
    const conteo = await abrirConteo(rol, notas, contadoEn);
    if (lineas.length) {
      await guardarLineasConteo(conteo.id, lineas, rol);
    }
    const preview = await previsualizarConteo(conteo.id);
    return NextResponse.json({ conteo, preview }, { status: 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos abrir el conteo", "[agent] conteo");
  }
}
