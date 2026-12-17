import { NextRequest, NextResponse } from "next/server";
import { esRol, requireHechoEscritura, requireLecturaAgente, responderArea } from "@/lib/agent-areas-http";
import { leerJson } from "@/lib/agent-fichas-http";
import { crearHechoNegocio, listarHechosNegocio } from "@/lib/hechos-negocio";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireLecturaAgente(request);
  if (denied) {
    return denied;
  }
  try {
    const search = request.nextUrl.searchParams;
    const hechos = await listarHechosNegocio({
      productoId: search.get("producto") ?? search.get("productoId"),
      proveedorId: search.get("proveedor") ?? search.get("proveedorId"),
      sujetoTipo: search.get("sujetoTipo") ?? search.get("sujeto"),
      q: search.get("q") ?? search.get("texto"),
      incluirInactivos: search.get("activo") === "false",
    });
    return NextResponse.json({ hechos });
  } catch (error) {
    return responderArea(error, "No pudimos leer los hechos de negocio", "[agent] hechos negocio");
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireHechoEscritura(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const hecho = await crearHechoNegocio(await leerJson(request), rol);
    return NextResponse.json({ hecho }, { status: 201 });
  } catch (error) {
    return responderArea(error, "No pudimos guardar el hecho de negocio", "[agent] hechos negocio post");
  }
}
