import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi } from "@/lib/agent-auth";
import { responderFicha } from "@/lib/agent-fichas-http";
import { listarFotosInternasLote } from "@/lib/fotos-internas";
import { leerIdsFotoInterna, leerTipoFotoInterna, type FotoInterna } from "@/lib/fotos-internas-shared";

export const dynamic = "force-dynamic";

function conUrl(foto: FotoInterna) {
  return { ...foto, url: `/api/agent/productos/${foto.productoId}/fotos-internas/${foto.id}` };
}

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const ids = leerIdsFotoInterna(request.nextUrl.searchParams.get("productos") ?? request.nextUrl.searchParams.get("ids"));
    const tipoParam = request.nextUrl.searchParams.get("tipo");
    const tipo = tipoParam ? leerTipoFotoInterna(tipoParam) : null;
    const lote = await listarFotosInternasLote(ids, tipo);
    return NextResponse.json({
      productos: lote.productos.map((producto) => ({
        ...producto,
        fotos: producto.fotos.map(conUrl),
      })),
      ausentes: lote.ausentes,
    });
  } catch (error) {
    return responderFicha(error, "No pudimos leer las fotos internas", "[agent] fotos internas lote");
  }
}
