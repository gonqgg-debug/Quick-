import { NextRequest, NextResponse } from "next/server";
import { requireAgentRol } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { moverFotoCatalogoAInterna } from "@/lib/fotos-internas";

export const dynamic = "force-dynamic";

type Params = { params: { id: string; fotoId: string } };

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const body = await request.json().catch(() => ({}));
    const record = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
    const resultado = await moverFotoCatalogoAInterna(decodeURIComponent(params.id), params.fotoId, record, rol);
    return NextResponse.json(
      {
        ...resultado,
        foto: {
          ...resultado.foto,
          url: `/api/agent/productos/${resultado.foto.productoId}/fotos-internas/${resultado.foto.id}`,
        },
      },
      { status: resultado.duplicada ? 200 : 201 }
    );
  } catch (error) {
    return responderFicha(error, "No pudimos pasar la foto a internas", "[agent] mover foto interna");
  }
}
