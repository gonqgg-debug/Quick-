import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { listarCatalogoExterno } from "@/lib/catalogo-externo";
import { responderFicha } from "@/lib/agent-fichas-http";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const search = request.nextUrl.searchParams;
    return NextResponse.json(
      await listarCatalogoExterno(params.id, {
        q: search.get("q"),
        cursor: search.get("cursor"),
      })
    );
  } catch (error) {
    return responderFicha(error, "No pudimos leer el catálogo del proveedor", "[admin] catalogo externo");
  }
}
