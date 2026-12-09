import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { abrirFotoProducto } from "@/lib/fichas";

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
