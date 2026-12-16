import { NextRequest, NextResponse } from "next/server";
import { borrarBancoAgente, guardarBancoAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const movimiento = await guardarBancoAgente(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ movimiento });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el movimiento del banco", "[agent] banco patch");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    await borrarBancoAgente(params.id, auth.rol, auth.aprobacion!);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return responderEscritura(error, "No pudimos borrar el movimiento del banco", "[agent] banco delete");
  }
}
