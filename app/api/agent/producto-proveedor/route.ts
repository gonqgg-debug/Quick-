import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { guardarRelacion, listarRelaciones } from "@/lib/fichas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const relaciones = await listarRelaciones({
      productoId: request.nextUrl.searchParams.get("productoId") ?? "",
      proveedorId: request.nextUrl.searchParams.get("proveedorId") ?? "",
    });
    return NextResponse.json({ relaciones });
  } catch (error) {
    return responderFicha(error, "No pudimos leer las relaciones", "[agent] producto-proveedor");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const relacion = await guardarRelacion(await leerJson(request), rol);
    return NextResponse.json({ relacion }, { status: 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar la relación", "[agent] producto-proveedor");
  }
}
