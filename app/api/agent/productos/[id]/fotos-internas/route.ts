import { NextRequest, NextResponse } from "next/server";
import { agentRolFromRequest, requireAgentApi } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { guardarFotoInterna, listarFotosInternas, prepararFotoInterna, prepararFotoInternaBytes } from "@/lib/fotos-internas";
import { resolverProductoId } from "@/lib/fichas";
import { FichaError } from "@/lib/fichas-shared";
import { leerTipoFotoInterna, parseFotoInternaMeta, type FotoInterna } from "@/lib/fotos-internas-shared";
import { todayDayKey } from "@/lib/local-day";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

function conUrl(clave: string, foto: FotoInterna) {
  return { ...foto, url: `/api/agent/productos/${encodeURIComponent(clave)}/fotos-internas/${foto.id}` };
}

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const clave = decodeURIComponent(params.id);
    const productoId = await resolverProductoId(clave);
    const tipoParam = request.nextUrl.searchParams.get("tipo");
    const tipo = tipoParam ? leerTipoFotoInterna(tipoParam) : null;
    const fotos = await listarFotosInternas(productoId, tipo);
    return NextResponse.json({ fotos: fotos.map((foto) => conUrl(clave, foto)) });
  } catch (error) {
    return responderFicha(error, "No pudimos leer las fotos internas", "[agent] fotos internas");
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await agentRolFromRequest(request);
  if (!rol) {
    const denied = await requireAgentApi(request);
    return denied ?? NextResponse.json({ error: "No autorizado" }, { status: 401 });
  }
  try {
    const clave = decodeURIComponent(params.id);
    const contentType = request.headers.get("content-type") ?? "";
    const fechaDefault = todayDayKey();
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const archivo = form.get("foto") ?? form.get("archivo") ?? form.get("file");
      if (!(archivo instanceof File)) {
        throw new FichaError("Adjunta la foto en el campo foto");
      }
      const meta = parseFotoInternaMeta(
        {
          tipo: form.get("tipo"),
          fecha: form.get("fecha"),
          origen: form.get("origen"),
          nota: form.get("nota"),
          subidoPor: form.get("subidoPor"),
          conteoId: form.get("conteoId"),
          facturaId: form.get("facturaId"),
        },
        rol,
        fechaDefault
      );
      const preparada = prepararFotoInternaBytes(new Uint8Array(await archivo.arrayBuffer()), archivo.type || null);
      const resultado = await guardarFotoInterna(clave, { ...preparada, nombre: archivo.name || null }, meta, rol);
      return NextResponse.json({ ...resultado, foto: conUrl(clave, resultado.foto) }, { status: resultado.duplicada ? 200 : 201 });
    }
    const body = await leerJson(request);
    if (typeof body.base64 !== "string" || !body.base64.trim()) {
      throw new FichaError("Manda la foto en base64 o como archivo");
    }
    const meta = parseFotoInternaMeta(body, rol, fechaDefault);
    const preparada = prepararFotoInterna(body.base64, typeof body.mime === "string" ? body.mime : null);
    const nombre = typeof body.nombre === "string" ? body.nombre : null;
    const resultado = await guardarFotoInterna(clave, { ...preparada, nombre }, meta, rol);
    return NextResponse.json({ ...resultado, foto: conUrl(clave, resultado.foto) }, { status: resultado.duplicada ? 200 : 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar la foto interna", "[agent] foto interna");
  }
}
