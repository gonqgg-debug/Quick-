import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { guardarVentaAgente } from "@/lib/agent-escritura";
import { listAgentVentas, parseAgentRange } from "@/lib/agent-read";
import { leerJson } from "@/lib/agent-fichas-http";
import { exigirAprobacionSensible } from "@/lib/agent-sensible";
import { parseVentaInput } from "@/lib/admin-ventas";
import { FichaError } from "@/lib/fichas-shared";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  const range = parseAgentRange(request.nextUrl.searchParams);
  if (!range.ok) {
    return NextResponse.json({ error: range.error }, { status: 400 });
  }
  try {
    return NextResponse.json(await listAgentVentas(range.range));
  } catch (error) {
    console.error("[agent] ventas", error);
    return NextResponse.json({ error: "No pudimos leer las ventas" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const body = await leerJson(request);
    const parsed = parseVentaInput(body);
    const aprobacion = parsed.anteriorAAyer ? exigirAprobacionSensible(body) : null;
    const venta = await guardarVentaAgente(body, rol, aprobacion);
    return NextResponse.json({ venta });
  } catch (error) {
    if (error instanceof FichaError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "No pudimos guardar la venta";
    const status = message === "La fecha no es válida" || message.startsWith("El monto") ? 400 : 500;
    if (status === 500) {
      console.error("[agent] ventas upsert", error);
    }
    return NextResponse.json({ error: message }, { status });
  }
}
