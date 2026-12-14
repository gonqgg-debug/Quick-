import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { abrirFotoProducto, borrarFotoProducto } from "@/lib/fichas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest, { params }: { params: { id: string; fotoId: string } }) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const foto = await abrirFotoProducto(decodeURIComponent(params.id), params.fotoId);
    return new NextResponse(Buffer.from(foto.bytes), {
      headers: {
        "Content-Type": foto.mime,
        "Content-Disposition": `inline; filename="${foto.nombre.replace(/"/g, "")}"`,
      },
    });
  } catch (error) {
    return responderFicha(error, "No pudimos abrir la foto", "[agent] foto");
  }
}

export async function DELETE(request: NextRequest, { params }: { params: { id: string; fotoId: string } }) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    await borrarFotoProducto(decodeURIComponent(params.id), params.fotoId);
    return NextResponse.json({ borrada: true });
  } catch (error) {
    return responderFicha(error, "No pudimos borrar la foto", "[agent] borrar foto");
  }
}
