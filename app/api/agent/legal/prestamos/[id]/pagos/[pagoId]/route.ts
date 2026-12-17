import { NextRequest, NextResponse } from "next/server";
import { archivoResponse, esRol, requireRodrigo, responderRrhhAgente } from "@/lib/agent-areas-http";
import { loadPagoArchivo } from "@/lib/legal";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; pagoId: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const rol = await requireRodrigo(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const file = await loadPagoArchivo(params.id, params.pagoId);
    if (!file) {
      return NextResponse.json({ error: "Este pago no tiene comprobante" }, { status: 404 });
    }
    return archivoResponse(file);
  } catch (error) {
    return responderRrhhAgente(error, "No pudimos abrir el comprobante");
  }
}
