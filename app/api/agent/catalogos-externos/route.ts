import { NextRequest, NextResponse } from "next/server";
import { requireLecturaAgente, responderArea } from "@/lib/agent-areas-http";
import { buscarCatalogosExternos } from "@/lib/catalogo-externo";

export const dynamic = "force-dynamic";

function parseActivo(value: string | null): boolean | null {
  if (value === "true") {
    return true;
  }
  if (value === "false") {
    return false;
  }
  return null;
}

function parseSinProducto(search: URLSearchParams): boolean {
  return search.get("sinProducto") === "true" || search.get("vinculado") === "false";
}

export async function GET(request: NextRequest) {
  const denied = await requireLecturaAgente(request);
  if (denied) {
    return denied;
  }
  try {
    const search = request.nextUrl.searchParams;
    const result = await buscarCatalogosExternos({
      q: search.get("q"),
      proveedorId: search.get("proveedorId") ?? search.get("proveedor"),
      activo: parseActivo(search.get("activo")),
      sinProducto: parseSinProducto(search),
      cursor: search.get("cursor"),
    });
    return NextResponse.json(result);
  } catch (error) {
    return responderArea(error, "No pudimos buscar los catálogos externos", "[agent] catalogos externos");
  }
}
