import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { archivoResponse, responderArea } from "@/lib/agent-areas-http";
import { loadArchivoProveedor } from "@/lib/catalogo-externo";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string; archivoId: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const file = await loadArchivoProveedor(params.id, params.archivoId);
    if (!file) {
      return NextResponse.json({ error: "No encontramos ese archivo" }, { status: 404 });
    }
    return archivoResponse(file);
  } catch (error) {
    return responderArea(error, "No pudimos abrir el archivo del proveedor", "[admin] archivo proveedor");
  }
}
