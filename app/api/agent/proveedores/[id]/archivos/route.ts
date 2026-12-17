import { NextRequest, NextResponse } from "next/server";
import { esRol, requireCatalogoEscritura, requireLecturaAgente, responderArea } from "@/lib/agent-areas-http";
import { crearArchivoProveedor, leerArchivoDeRequest, listarArchivosProveedor } from "@/lib/catalogo-externo";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireLecturaAgente(request);
  if (denied) {
    return denied;
  }
  try {
    return NextResponse.json({ archivos: await listarArchivosProveedor(params.id) });
  } catch (error) {
    return responderArea(error, "No pudimos leer los archivos del proveedor", "[agent] archivos proveedor");
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireCatalogoEscritura(request);
  if (!esRol(rol)) {
    return rol;
  }
  try {
    const upload = await leerArchivoDeRequest(request);
    const archivo = await crearArchivoProveedor(params.id, {
      bytes: upload.bytes,
      filename: upload.filename,
      nota: upload.nota,
      actor: rol,
    });
    return NextResponse.json({ archivo }, { status: 201 });
  } catch (error) {
    return responderArea(error, "No pudimos guardar el archivo del proveedor", "[agent] archivos proveedor post");
  }
}
