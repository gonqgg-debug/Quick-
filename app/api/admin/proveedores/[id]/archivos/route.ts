import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { crearArchivoProveedor, leerArchivoDeRequest, listarArchivosProveedor } from "@/lib/catalogo-externo";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const archivos = (await listarArchivosProveedor(params.id)).map((archivo) => ({
      ...archivo,
      url: `/api/admin/proveedores/${params.id}/archivos/${archivo.id}`,
    }));
    return NextResponse.json({ archivos });
  } catch (error) {
    return responderFicha(error, "No pudimos leer los archivos del proveedor", "[admin] archivos proveedor");
  }
}

export async function POST(request: NextRequest, { params }: { params: { id: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const upload = await leerArchivoDeRequest(request);
    const archivo = await crearArchivoProveedor(params.id, {
      bytes: upload.bytes,
      filename: upload.filename,
      nota: upload.nota,
      actor: auth.email ?? "admin",
    });
    return NextResponse.json(
      { archivo: { ...archivo, url: `/api/admin/proveedores/${params.id}/archivos/${archivo.id}` } },
      { status: 201 }
    );
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el archivo del proveedor", "[admin] archivos proveedor post");
  }
}
