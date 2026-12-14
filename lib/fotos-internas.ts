import { randomUUID } from "node:crypto";
import { FichaError } from "@/lib/fichas-shared";
import { borrarFotoProducto, prepararFoto, prepararFotoBytes, resolverProductoId } from "@/lib/fichas";
import {
  FOTOS_INTERNAS_POR_PRODUCTO,
  parseFotoInternaMeta,
  tipoInternoDesdeCatalogo,
  type FotoInterna,
  type FotoInternaMeta,
  type TipoFotoInterna,
} from "@/lib/fotos-internas-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";

const FOTO_BUCKET = "producto-fotos-internas";
const FOTO_MAX = 4 * 1024 * 1024;

const SELECT =
  "id, producto_id, tipo, fecha, origen, subido_por, actor, nota, conteo_id, factura_id, mime, nombre";

type FotoRow = {
  id: string;
  producto_id: string;
  tipo: string;
  fecha: string;
  origen: string;
  subido_por: string;
  actor: string;
  nota: string | null;
  conteo_id: string | null;
  factura_id: string | null;
  mime: string;
  nombre: string | null;
  storage_path?: string;
  sha256?: string;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function mapFoto(row: FotoRow): FotoInterna {
  return {
    id: String(row.id),
    productoId: String(row.producto_id),
    tipo: row.tipo as FotoInterna["tipo"],
    fecha: String(row.fecha).slice(0, 10),
    origen: row.origen as FotoInterna["origen"],
    subidoPor: String(row.subido_por),
    actor: String(row.actor),
    nota: text(row.nota),
    conteoId: text(row.conteo_id),
    facturaId: text(row.factura_id),
    mime: String(row.mime),
    nombre: text(row.nombre),
  };
}

let bucketListo: Promise<void> | null = null;

async function asegurarBucket(): Promise<void> {
  if (!bucketListo) {
    bucketListo = (async () => {
      const supabase = getSupabaseAdminClient();
      const { data } = await supabase.storage.listBuckets();
      if (data?.some((bucket) => bucket.id === FOTO_BUCKET)) {
        return;
      }
      const { error } = await supabase.storage.createBucket(FOTO_BUCKET, { public: false, fileSizeLimit: FOTO_MAX });
      if (error && !/already exists/i.test(error.message)) {
        throw new FichaError("No pudimos guardar la foto");
      }
    })().catch((error) => {
      bucketListo = null;
      throw error;
    });
  }
  await bucketListo;
}

async function exigirReferencia(tabla: "inventario_sesiones" | "facturas", id: string, mensaje: string): Promise<void> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from(tabla).select("id").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data?.id) {
    throw new FichaError(mensaje);
  }
}

export async function listarFotosInternas(productoId: string, tipo?: TipoFotoInterna | null): Promise<FotoInterna[]> {
  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("producto_fotos_internas")
    .select(SELECT)
    .eq("producto_id", productoId)
    .order("fecha", { ascending: false })
    .order("creado_en", { ascending: false })
    .limit(200);
  if (tipo) {
    query = query.eq("tipo", tipo);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return ((data ?? []) as FotoRow[]).map(mapFoto);
}

export async function listarFotosInternasLote(
  claves: readonly string[],
  tipo?: TipoFotoInterna | null
): Promise<{ productos: Array<{ productoId: string; nombre: string; codigoOdoo: string | null; fotos: FotoInterna[] }>; ausentes: string[] }> {
  const ids: string[] = [];
  const ausentes: string[] = [];
  for (const clave of claves) {
    try {
      const productoId = await resolverProductoId(clave);
      if (!ids.includes(productoId)) {
        ids.push(productoId);
      }
    } catch (error) {
      if (error instanceof FichaError && error.status === 404) {
        ausentes.push(clave);
        continue;
      }
      throw error;
    }
  }
  if (!ids.length) {
    return { productos: [], ausentes };
  }
  const supabase = getSupabaseAdminClient();
  const [listas, nombres] = await Promise.all([
    Promise.all(ids.map((productoId) => listarFotosInternas(productoId, tipo))),
    supabase.from("products").select("id, nombre, codigo_odoo").in("id", ids),
  ]);
  if (nombres.error) {
    throw nombres.error;
  }
  const porProducto = new Map(ids.map((productoId, index) => [productoId, (listas[index] ?? []).slice(0, FOTOS_INTERNAS_POR_PRODUCTO)]));
  const info = new Map((nombres.data ?? []).map((row) => [String(row.id), row]));
  const productos = ids.map((productoId) => {
    const row = info.get(productoId);
    return {
      productoId,
      nombre: row ? String(row.nombre ?? "") : "",
      codigoOdoo: text(row?.codigo_odoo),
      fotos: porProducto.get(productoId) ?? [],
    };
  });
  return { productos, ausentes };
}

export async function guardarFotoInterna(
  clave: string,
  archivo: { bytes: Uint8Array; mime: string; sha256: string; nombre: string | null },
  meta: FotoInternaMeta,
  actor: string
): Promise<{ duplicada: boolean; foto: FotoInterna }> {
  const productoId = await resolverProductoId(clave);
  if (meta.conteoId) {
    await exigirReferencia("inventario_sesiones", meta.conteoId, "El conteo no existe");
  }
  if (meta.facturaId) {
    await exigirReferencia("facturas", meta.facturaId, "La factura no existe");
  }
  const supabase = getSupabaseAdminClient();
  const { data: previa, error: previaError } = await supabase
    .from("producto_fotos_internas")
    .select(SELECT)
    .eq("producto_id", productoId)
    .eq("sha256", archivo.sha256)
    .maybeSingle();
  if (previaError) {
    throw previaError;
  }
  if (previa?.id) {
    return { duplicada: true, foto: mapFoto(previa as FotoRow) };
  }
  await asegurarBucket();
  const extension = archivo.mime === "image/png" ? "png" : archivo.mime === "image/webp" ? "webp" : "jpg";
  const path = `${productoId}/${randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from(FOTO_BUCKET).upload(path, archivo.bytes, {
    contentType: archivo.mime,
    upsert: false,
  });
  if (uploadError) {
    throw new FichaError("No pudimos guardar la foto");
  }
  const { data, error } = await supabase
    .from("producto_fotos_internas")
    .insert({
      producto_id: productoId,
      tipo: meta.tipo,
      fecha: meta.fecha,
      origen: meta.origen,
      subido_por: meta.subidoPor,
      actor,
      nota: meta.nota,
      conteo_id: meta.conteoId,
      factura_id: meta.facturaId,
      sha256: archivo.sha256,
      mime: archivo.mime,
      nombre: archivo.nombre,
      storage_path: path,
    })
    .select(SELECT)
    .single();
  if (error) {
    await supabase.storage.from(FOTO_BUCKET).remove([path]);
    if (error.code === "23505") {
      const otra = await supabase
        .from("producto_fotos_internas")
        .select(SELECT)
        .eq("producto_id", productoId)
        .eq("sha256", archivo.sha256)
        .maybeSingle();
      if (otra.data?.id) {
        return { duplicada: true, foto: mapFoto(otra.data as FotoRow) };
      }
    }
    throw error;
  }
  return { duplicada: false, foto: mapFoto(data as FotoRow) };
}

export async function abrirFotoInterna(clave: string, fotoId: string): Promise<{ bytes: Uint8Array; mime: string; nombre: string }> {
  const productoId = await resolverProductoId(clave);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_fotos_internas")
    .select("storage_path, mime, nombre, producto_id")
    .eq("id", fotoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data || data.producto_id !== productoId || typeof data.storage_path !== "string") {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const archivo = await supabase.storage.from(FOTO_BUCKET).download(data.storage_path);
  if (archivo.error || !archivo.data) {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const bytes = new Uint8Array(await archivo.data.arrayBuffer());
  return {
    bytes,
    mime: String(data.mime || "application/octet-stream"),
    nombre: text(data.nombre) ?? "foto",
  };
}

const CATALOGO_BUCKET = "producto-fotos";

export async function moverFotoCatalogoAInterna(
  clave: string,
  fotoId: string,
  body: Record<string, unknown>,
  actor: string
): Promise<{ duplicada: boolean; foto: FotoInterna }> {
  const productoId = await resolverProductoId(clave);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_fotos")
    .select("id, producto_id, tipo, fecha, mime, nombre, storage_path")
    .eq("id", fotoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data || data.producto_id !== productoId || typeof data.storage_path !== "string") {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const archivo = await supabase.storage.from(CATALOGO_BUCKET).download(data.storage_path);
  if (archivo.error || !archivo.data) {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const bytes = new Uint8Array(await archivo.data.arrayBuffer());
  const preparada = prepararFotoInternaBytes(bytes, typeof data.mime === "string" ? data.mime : null);
  const fecha = String(data.fecha).slice(0, 10);
  const meta = parseFotoInternaMeta(
    {
      tipo: body.tipo ?? tipoInternoDesdeCatalogo(String(data.tipo ?? "")),
      origen: body.origen ?? "conteo",
      fecha: body.fecha ?? fecha,
      nota: body.nota,
      subidoPor: body.subidoPor,
      conteoId: body.conteoId,
      facturaId: body.facturaId,
    },
    actor,
    fecha
  );
  const guardada = await guardarFotoInterna(productoId, { ...preparada, nombre: text(data.nombre) }, meta, actor);
  await borrarFotoProducto(productoId, fotoId);
  return guardada;
}

export async function borrarFotoInterna(clave: string, fotoId: string): Promise<void> {
  const productoId = await resolverProductoId(clave);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_fotos_internas")
    .select("id, storage_path, producto_id")
    .eq("id", fotoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data || data.producto_id !== productoId) {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const { error: deleteError } = await supabase.from("producto_fotos_internas").delete().eq("id", fotoId).eq("producto_id", productoId);
  if (deleteError) {
    throw deleteError;
  }
  if (typeof data.storage_path === "string" && data.storage_path) {
    await supabase.storage.from(FOTO_BUCKET).remove([data.storage_path]);
  }
}

export function prepararFotoInterna(base64: string, mime: string | null) {
  return prepararFoto(base64, mime);
}

export function prepararFotoInternaBytes(bytes: Uint8Array, mime: string | null) {
  if (bytes.byteLength > FOTO_MAX) {
    throw new FichaError("La foto pasa de 4 MB");
  }
  return prepararFotoBytes(bytes, mime);
}
