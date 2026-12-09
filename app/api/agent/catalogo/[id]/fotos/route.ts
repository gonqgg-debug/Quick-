import { NextRequest, NextResponse } from "next/server";
import { requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { guardarFotoProducto, listarFotos, prepararFoto, prepararFotoBytes, resolverProductoId } from "@/lib/fichas";
import { FichaError } from "@/lib/fichas-shared";
import { todayDayKey } from "@/lib/local-day";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const id = await resolverProductoId(decodeURIComponent(params.id));
    const fotos = await listarFotos(id);
    return NextResponse.json({
      fotos: fotos.map((foto) => ({ ...foto, url: `/api/agent/catalogo/${encodeURIComponent(params.id)}/fotos/${foto.id}` })),
    });
  } catch (error) {
    return responderFicha(error, "No pudimos leer las fotos", "[agent] fotos");
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo", "phillip"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const clave = decodeURIComponent(params.id);
    const contentType = request.headers.get("content-type") ?? "";
    let bytes: Uint8Array;
    let mime: string | null = null;
    let tipo = "frente";
    let fecha = todayDayKey();
    let nombre: string | null = null;
    if (contentType.includes("multipart/form-data")) {
      const form = await request.formData();
      const archivo = form.get("foto") ?? form.get("archivo") ?? form.get("file");
      if (!(archivo instanceof File)) {
        throw new FichaError("Adjunta la foto en el campo foto");
      }
      bytes = new Uint8Array(await archivo.arrayBuffer());
      mime = archivo.type || null;
      nombre = archivo.name || null;
      tipo = typeof form.get("tipo") === "string" ? String(form.get("tipo")) : tipo;
      fecha = typeof form.get("fecha") === "string" && String(form.get("fecha")) ? String(form.get("fecha")) : fecha;
      const preparada = prepararFotoBytes(bytes, mime);
      const resultado = await guardarFotoProducto(clave, { ...preparada, tipo, fecha, nombre }, rol);
      return NextResponse.json(resultado, { status: resultado.duplicada ? 200 : 201 });
    }
    const body = await leerJson(request);
    if (typeof body.base64 !== "string" || !body.base64.trim()) {
      throw new FichaError("Manda la foto en base64 o como archivo");
    }
    tipo = typeof body.tipo === "string" ? body.tipo : tipo;
    fecha = typeof body.fecha === "string" && body.fecha ? body.fecha : fecha;
    nombre = typeof body.nombre === "string" ? body.nombre : null;
    mime = typeof body.mime === "string" ? body.mime : null;
    const preparada = prepararFoto(body.base64, mime);
    const resultado = await guardarFotoProducto(clave, { ...preparada, tipo, fecha, nombre }, rol);
    return NextResponse.json(resultado, { status: resultado.duplicada ? 200 : 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar la foto", "[agent] foto producto");
  }
}
