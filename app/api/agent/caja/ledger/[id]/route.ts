import { NextRequest, NextResponse } from "next/server";
import { borrarLedgerAgente, guardarLedgerAgente } from "@/lib/agent-escritura";
import { escrituraRodrigo, responderEscritura } from "@/lib/agent-escritura-http";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function PATCH(request: NextRequest, { params }: Params) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const ledger = await guardarLedgerAgente(params.id, auth.body, auth.rol, auth.aprobacion!);
    return NextResponse.json({ ledger });
  } catch (error) {
    return responderEscritura(error, "No pudimos guardar el movimiento de caja", "[agent] ledger patch");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const auth = await escrituraRodrigo(request, { sensible: true });
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    await borrarLedgerAgente(params.id, auth.rol, auth.aprobacion!);
    return NextResponse.json({ ok: true });
  } catch (error) {
    return responderEscritura(error, "No pudimos borrar el movimiento de caja", "[agent] ledger delete");
  }
}
