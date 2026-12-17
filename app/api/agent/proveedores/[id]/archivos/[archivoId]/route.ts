import { NextRequest, NextResponse } from "next/server";
import { archivoResponse, requireLecturaAgente, responderArea } from "@/lib/agent-areas-http";
import { loadArchivoProveedor } from "@/lib/catalogo-externo";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; archivoId: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireLecturaAgente(request);
  if (denied) {
    return denied;
  }
  try {
    const file = await loadArchivoProveedor(params.id, params.archivoId);
    if (!file) {
      return NextResponse.json({ error: "No encontramos ese archivo" }, { status: 404 });
    }
    return archivoResponse(file);
  } catch (error) {
    return responderArea(error, "No pudimos abrir el archivo del proveedor", "[agent] archivo proveedor");
  }
}
