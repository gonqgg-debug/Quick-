import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { abrirFotoInterna } from "@/lib/fotos-internas";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string; fotoId: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const foto = await abrirFotoInterna(params.id, params.fotoId);
    return new NextResponse(Buffer.from(foto.bytes), {
      headers: {
        "Content-Type": foto.mime,
        "Content-Disposition": `inline; filename="${foto.nombre.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
        "X-Robots-Tag": "noindex",
      },
    });
  } catch (error) {
    return responderFicha(error, "No pudimos abrir la foto interna", "[admin] foto interna");
  }
}
