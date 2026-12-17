import { NextRequest, NextResponse } from "next/server";
import { esRol, requireCatalogoEscritura, requireLecturaAgente, responderArea } from "@/lib/agent-areas-http";
import { leerJson } from "@/lib/agent-fichas-http";
import { listarCatalogoExterno, upsertCatalogoExterno } from "@/lib/catalogo-externo";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireLecturaAgente(request);
  if (denied) {
    return denied;
  }
  try {
    const search = request.nextUrl.searchParams;
    const result = await listarCatalogoExterno(params.id, {
      q: search.get("q"),
      cursor: search.get("cursor"),
    });
    return NextResponse.json(result);
  } catch (error) {
    return responderArea(error, "No pudimos leer el catálogo del proveedor", "[agent] catalogo externo");
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireCatalogoEscritura(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const body = await leerJson(request);
    const result = await upsertCatalogoExterno(params.id, body.items, rol);
    return NextResponse.json(result, { status: 201 });
  } catch (error) {
    return responderArea(error, "No pudimos guardar el catálogo del proveedor", "[agent] catalogo externo post");
  }
}
