import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { ajustarBalance, listarBalances } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json(await listarBalances());
  } catch (error) {
    return responderEscritura(error, "No pudimos leer los balances", "[agent] balances");
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    return NextResponse.json(await ajustarBalance(auth.body, auth.rol, auth.aprobacion!));
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el saldo", "[agent] balances patch");
  }
}
