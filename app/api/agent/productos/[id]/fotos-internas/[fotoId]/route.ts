import { NextRequest, NextResponse } from "next/server";
import { agentRolFromRequest, requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { abrirFotoInterna, borrarFotoInterna } from "@/lib/fotos-internas";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; fotoId: string } };

const PRIVADA = {
  "Cache-Control": "private, no-store",
  "X-Robots-Tag": "noindex",
};

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const foto = await abrirFotoInterna(decodeURIComponent(params.id), params.fotoId);
    return new NextResponse(Buffer.from(foto.bytes), {
      headers: {
        ...PRIVADA,
        "Content-Type": foto.mime,
        "Content-Disposition": `inline; filename="${foto.nombre.replace(/"/g, "")}"`,
      },
    });
  } catch (error) {
    return responderFicha(error, "No pudimos abrir la foto interna", "[agent] foto interna");
  }
}

export async function DELETE(request: NextRequest, { params }: Params) {
  const rol = await agentRolFromRequest(request);
  if (!rol) {
    const denied = await requireAgentApi(request);
    return denied ?? NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  try {
    await borrarFotoInterna(decodeURIComponent(params.id), params.fotoId);
    return NextResponse.json({ borrada: true });
  } catch (error) {
    return responderFicha(error, "No pudimos borrar la foto interna", "[agent] foto interna");
  }
}
