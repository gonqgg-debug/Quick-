import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { crearPresupuesto, listarPresupuestos } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";
import { todayDayKey } from "@/lib/local-day";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const mes = request.nextUrl.searchParams.get("mes") || todayDayKey().slice(0, 7);
    return NextResponse.json(await listarPresupuestos(mes));
  } catch (error) {
    return responderEscritura(error, "No pudimos leer los presupuestos", "[agent] presupuestos");
  }
}

export async function POST(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const item = await crearPresupuesto(auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ presupuesto: item }, { status: 201 });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el presupuesto", "[agent] presupuestos post");
  }
}
