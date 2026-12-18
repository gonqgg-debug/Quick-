import { getProveedorById } from "@/lib/admin-compras";
import {
  CATALOGO_EXTERNO_PAGE,
  claveCatalogoExterno,
  coincideCatalogo,
  leerItemsCatalogo,
  normalizarClaveCatalogo,
  relevanciaCatalogo,
  sanearBusquedaCatalogo,
  type ItemCatalogoEntrada,
  type ItemCatalogoExterno,
  type ItemCatalogoExternoGlobal,
} from "@/lib/catalogo-externo-shared";
import { esEsquemaPendiente, FichaError } from "@/lib/fichas-shared";
import { isUuid } from "@/lib/facturas-shared";
import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { toMoney } from "@/lib/money";
import {
  downloadProveedorArchivo,
  extensionForProveedorArchivo,
  parseProveedorArchivoBytes,
  PROVEEDOR_ARCHIVO_MAX_BYTES,
  removeProveedorArchivo,
  storeProveedorArchivo,
  tipoDeMime,
  type TipoArchivoProveedor,
} from "@/lib/proveedor-archivos";
import { getSupabaseAdminClient } from "@/lib/supabase";

export type ArchivoProveedor = {
  id: string;
  proveedorId: string;
  filename: string;
  mime: string;
  tipo: TipoArchivoProveedor;
  nota: string | null;
  actor: string;
  creadoEn: string;
  url: string;
};

const ITEM_SELECT =
  "id, proveedor_id, codigo_proveedor, nombre, presentacion, nombre_norm, presentacion_norm, precio_lista, unidad, producto_id, archivo_fuente, activo, creado_en, actualizado_en";
const ITEM_SELECT_GLOBAL = `${ITEM_SELECT}, proveedores ( nombre )`;
const CATALOGO_EXTERNO_GLOBAL_SCAN = 500;

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function mapItem(row: Record<string, unknown>): ItemCatalogoExterno {
  return {
    id: String(row.id),
    proveedorId: String(row.proveedor_id),
    codigoProveedor: text(row.codigo_proveedor),
    nombre: String(row.nombre ?? ""),
    presentacion: text(row.presentacion),
    nombreNorm: String(row.nombre_norm ?? ""),
    presentacionNorm: String(row.presentacion_norm ?? ""),
    precioLista: row.precio_lista == null ? null : toMoney(row.precio_lista),
    unidad: text(row.unidad),
    productoId: typeof row.producto_id === "string" ? row.producto_id : null,
    archivoFuente: text(row.archivo_fuente),
    activo: row.activo !== false,
    creadoEn: String(row.creado_en ?? ""),
    actualizadoEn: String(row.actualizado_en ?? ""),
  };
}

function nombreProveedorDe(row: Record<string, unknown>, fallbackId: string): string {
  const embed = row.proveedores;
  const raw = Array.isArray(embed) ? embed[0] : embed;
  if (raw && typeof raw === "object") {
    const nombre = (raw as { nombre?: unknown }).nombre;
    if (typeof nombre === "string" && nombre.trim()) {
      return nombre.trim();
    }
  }
  return fallbackId;
}

function mapItemGlobal(row: Record<string, unknown>): ItemCatalogoExternoGlobal {
  const item = mapItem(row);
  return {
    id: item.id,
    proveedorId: item.proveedorId,
    proveedorNombre: nombreProveedorDe(row, item.proveedorId),
    codigoProveedor: item.codigoProveedor,
    nombre: item.nombre,
    presentacion: item.presentacion,
    precioLista: item.precioLista,
    unidad: item.unidad,
    productoId: item.productoId,
    archivoFuente: item.archivoFuente,
    activo: item.activo,
    updatedAt: item.actualizadoEn,
  };
}

function mapArchivo(row: Record<string, unknown>): ArchivoProveedor {
  const proveedorId = String(row.proveedor_id);
  const id = String(row.id);
  return {
    id,
    proveedorId,
    filename: String(row.filename ?? "archivo"),
    mime: String(row.mime ?? "application/octet-stream"),
    tipo: (row.tipo === "audio" || row.tipo === "imagen" || row.tipo === "pdf" ? row.tipo : "pdf") as TipoArchivoProveedor,
    nota: text(row.nota),
    actor: String(row.actor ?? ""),
    creadoEn: String(row.creado_en ?? ""),
    url: `/api/agent/proveedores/${proveedorId}/archivos/${id}`,
  };
}

export async function requireProveedor(id: string) {
  if (!isUuid(id)) {
    throw new FichaError("No encontramos ese proveedor", 404);
  }
  const proveedor = await getProveedorById(id);
  if (!proveedor) {
    throw new FichaError("No encontramos ese proveedor", 404);
  }
  return proveedor;
}

function filaDe(proveedorId: string, item: ItemCatalogoEntrada) {
  const clave = claveCatalogoExterno(item);
  return {
    proveedor_id: proveedorId,
    codigo_proveedor: item.codigoProveedor,
    nombre: item.nombre,
    presentacion: item.presentacion,
    nombre_norm: clave.tipo === "nombre" ? clave.nombreNorm : normalizarClaveCatalogo(item.nombre),
    presentacion_norm: clave.tipo === "nombre" ? clave.presentacionNorm : normalizarClaveCatalogo(item.presentacion),
    precio_lista: item.precioLista,
    unidad: item.unidad,
    producto_id: item.productoId,
    archivo_fuente: item.archivoFuente,
    activo: item.activo,
    actualizado_en: new Date().toISOString(),
  };
}

async function buscarExistente(proveedorId: string, item: ItemCatalogoEntrada): Promise<ItemCatalogoExterno | null> {
  const supabase = getSupabaseAdminClient();
  const clave = claveCatalogoExterno(item);
  let query = supabase.from("catalogo_externo_proveedor").select(ITEM_SELECT).eq("proveedor_id", proveedorId);
  if (clave.tipo === "codigo") {
    query = query.eq("codigo_proveedor", clave.codigo);
  } else {
    query = query.is("codigo_proveedor", null).eq("nombre_norm", clave.nombreNorm).eq("presentacion_norm", clave.presentacionNorm);
  }
  const { data, error } = await query.maybeSingle();
  if (error) {
    if (esEsquemaPendiente(error)) {
      throw new FichaError("Falta aplicar la migración del catálogo externo.", 500);
    }
    throw error;
  }
  return data ? mapItem(data as Record<string, unknown>) : null;
}

async function upsertUno(proveedorId: string, item: ItemCatalogoEntrada): Promise<"created" | "updated"> {
  const supabase = getSupabaseAdminClient();
  const existente = await buscarExistente(proveedorId, item);
  const fila = filaDe(proveedorId, item);
  if (existente) {
    const { error } = await supabase.from("catalogo_externo_proveedor").update(fila).eq("id", existente.id);
    if (error) {
      throw error;
    }
    return "updated";
  }
  const { error } = await supabase.from("catalogo_externo_proveedor").insert(fila);
  if (error) {
    throw error;
  }
  return "created";
}

export async function listarCatalogoExterno(
  proveedorId: string,
  filtro: { q?: string | null; cursor?: string | null }
): Promise<{ items: ItemCatalogoExterno[]; nextCursor: string | null }> {
  await requireProveedor(proveedorId);
  const offset = Math.max(0, Number.parseInt(filtro.cursor ?? "0", 10) || 0);
  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("catalogo_externo_proveedor")
    .select(ITEM_SELECT)
    .eq("proveedor_id", proveedorId)
    .order("nombre_norm")
    .order("id")
    .range(offset, offset + CATALOGO_EXTERNO_PAGE);
  const q = sanearBusquedaCatalogo(filtro.q);
  if (q) {
    query = query.or(`nombre.ilike.%${q}%,presentacion.ilike.%${q}%,codigo_proveedor.ilike.%${q}%`);
  }
  const { data, error } = await query;
  if (error) {
    if (esEsquemaPendiente(error)) {
      throw new FichaError("Falta aplicar la migración del catálogo externo.", 500);
    }
    throw error;
  }
  const rows = (data ?? []).map((row) => mapItem(row as Record<string, unknown>));
  const hasMore = rows.length > CATALOGO_EXTERNO_PAGE;
  const items = hasMore ? rows.slice(0, CATALOGO_EXTERNO_PAGE) : rows;
  return {
    items,
    nextCursor: hasMore ? String(offset + CATALOGO_EXTERNO_PAGE) : null,
  };
}

export async function buscarCatalogosExternos(filtro: {
  q?: string | null;
  proveedorId?: string | null;
  activo?: boolean | null;
  sinProducto?: boolean | null;
  cursor?: string | null;
}): Promise<{ items: ItemCatalogoExternoGlobal[]; nextCursor: string | null }> {
  const proveedorId = (filtro.proveedorId ?? "").trim();
  if (proveedorId && !isUuid(proveedorId)) {
    throw new FichaError("El proveedorId no es un UUID");
  }
  const offset = Math.max(0, Number.parseInt(filtro.cursor ?? "0", 10) || 0);
  const q = sanearBusquedaCatalogo(filtro.q);
  const supabase = getSupabaseAdminClient();
  let query = supabase.from("catalogo_externo_proveedor").select(ITEM_SELECT_GLOBAL);
  if (proveedorId) {
    query = query.eq("proveedor_id", proveedorId);
  }
  if (filtro.activo === true) {
    query = query.eq("activo", true);
  } else if (filtro.activo === false) {
    query = query.eq("activo", false);
  }
  if (filtro.sinProducto) {
    query = query.is("producto_id", null);
  }
  if (q) {
    query = query.or(`nombre.ilike.%${q}%,presentacion.ilike.%${q}%,codigo_proveedor.ilike.%${q}%`);
    query = query.order("nombre_norm").order("id").range(0, CATALOGO_EXTERNO_GLOBAL_SCAN - 1);
  } else {
    query = query.order("nombre_norm").order("id").range(offset, offset + CATALOGO_EXTERNO_PAGE);
  }
  const { data, error } = await query;
  if (error) {
    if (esEsquemaPendiente(error)) {
      throw new FichaError("Falta aplicar la migración del catálogo externo.", 500);
    }
    throw error;
  }
  let rows = (data ?? []).map((row) => mapItemGlobal(row as Record<string, unknown>));
  if (q) {
    rows = rows
      .map((item) => ({ item, score: relevanciaCatalogo(q, item) }))
      .sort((left, right) => {
        if (right.score !== left.score) {
          return right.score - left.score;
        }
        const byName = left.item.nombre.localeCompare(right.item.nombre, "es");
        if (byName !== 0) {
          return byName;
        }
        return left.item.id.localeCompare(right.item.id);
      })
      .map((entry) => entry.item);
    const page = rows.slice(offset, offset + CATALOGO_EXTERNO_PAGE + 1);
    const hasMore = page.length > CATALOGO_EXTERNO_PAGE;
    const items = hasMore ? page.slice(0, CATALOGO_EXTERNO_PAGE) : page;
    return {
      items,
      nextCursor: hasMore ? String(offset + CATALOGO_EXTERNO_PAGE) : null,
    };
  }
  const hasMore = rows.length > CATALOGO_EXTERNO_PAGE;
  const items = hasMore ? rows.slice(0, CATALOGO_EXTERNO_PAGE) : rows;
  return {
    items,
    nextCursor: hasMore ? String(offset + CATALOGO_EXTERNO_PAGE) : null,
  };
}

export async function contarCatalogoExterno(proveedorId: string): Promise<number> {
  try {
    const supabase = getSupabaseAdminClient();
    const { count, error } = await supabase
      .from("catalogo_externo_proveedor")
      .select("id", { count: "exact", head: true })
      .eq("proveedor_id", proveedorId)
      .eq("activo", true);
    if (error) {
      throw error;
    }
    return count ?? 0;
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return 0;
    }
    throw error;
  }
}

export async function coincidenciasCatalogoExterno(proveedorId: string, texto: string, limite = 8): Promise<ItemCatalogoExterno[]> {
  try {
    const q = texto.trim().split(/\s+/).slice(0, 3).join(" ");
    const { items } = await listarCatalogoExterno(proveedorId, { q, cursor: "0" });
    return items.filter((item) => coincideCatalogo(texto, item)).slice(0, limite);
  } catch (error) {
    if (esEsquemaPendiente(error) || (error instanceof FichaError && (error.status === 404 || /migración/i.test(error.message)))) {
      return [];
    }
    throw error;
  }
}

export async function upsertCatalogoExterno(
  proveedorId: string,
  rawItems: unknown,
  actor: string
): Promise<{ created: number; updated: number; total: number }> {
  await requireProveedor(proveedorId);
  const items = leerItemsCatalogo(rawItems);
  let created = 0;
  let updated = 0;
  for (const item of items) {
    const result = await upsertUno(proveedorId, item);
    if (result === "created") {
      created += 1;
    } else {
      updated += 1;
    }
  }
  await registrarCambiosAgente(
    "catalogo_externo",
    proveedorId,
    actor,
    { count: 0 },
    { created, updated, total: items.length }
  );
  return { created, updated, total: items.length };
}

export async function listarArchivosProveedor(proveedorId: string): Promise<ArchivoProveedor[]> {
  await requireProveedor(proveedorId);
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("archivos_proveedor")
      .select("id, proveedor_id, filename, mime, tipo, nota, actor, creado_en")
      .eq("proveedor_id", proveedorId)
      .order("creado_en", { ascending: false });
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => mapArchivo(row as Record<string, unknown>));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function crearArchivoProveedor(
  proveedorId: string,
  input: { bytes: Uint8Array; filename?: string | null; nota?: string | null; actor: string }
): Promise<ArchivoProveedor> {
  await requireProveedor(proveedorId);
  if (input.bytes.length > PROVEEDOR_ARCHIVO_MAX_BYTES) {
    throw new FichaError("El archivo no puede pasar de 8 MB");
  }
  const { mime } = parseProveedorArchivoBytes(input.bytes);
  const path = await storeProveedorArchivo(proveedorId, input.bytes, mime);
  const filename = (input.filename?.trim() || `archivo.${extensionForProveedorArchivo(mime)}`).slice(0, 180);
  const tipo = tipoDeMime(mime);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("archivos_proveedor")
    .insert({
      proveedor_id: proveedorId,
      filename,
      mime,
      storage_path: path,
      tipo,
      nota: input.nota?.trim() || null,
      actor: input.actor,
    })
    .select("id, proveedor_id, filename, mime, tipo, nota, actor, creado_en")
    .single();
  if (error) {
    await removeProveedorArchivo(path);
    if (esEsquemaPendiente(error)) {
      throw new FichaError("Falta aplicar la migración del catálogo externo.", 500);
    }
    throw error;
  }
  const archivo = mapArchivo(data as Record<string, unknown>);
  await registrarCambiosAgente("archivo_proveedor", archivo.id, input.actor, { id: null }, { id: archivo.id, filename });
  return archivo;
}

export async function loadArchivoProveedor(proveedorId: string, archivoId: string) {
  if (!isUuid(proveedorId) || !isUuid(archivoId)) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("archivos_proveedor")
    .select("storage_path, filename, proveedor_id")
    .eq("id", archivoId)
    .eq("proveedor_id", proveedorId)
    .maybeSingle();
  if (error) {
    if (esEsquemaPendiente(error)) {
      return null;
    }
    throw error;
  }
  const path = typeof data?.storage_path === "string" ? data.storage_path : "";
  if (!path) {
    return null;
  }
  const file = await downloadProveedorArchivo(path);
  if (!file) {
    return null;
  }
  return { ...file, filename: typeof data?.filename === "string" ? data.filename : "archivo" };
}

export async function leerArchivoDeRequest(request: Request): Promise<{
  bytes: Uint8Array;
  filename: string | null;
  nota: string | null;
  body: Record<string, unknown>;
}> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const file = form.get("archivo") ?? form.get("file");
    const nota = typeof form.get("nota") === "string" ? String(form.get("nota")) : null;
    if (!(file instanceof File) || file.size === 0) {
      throw new FichaError("Adjunta un archivo");
    }
    const bytes = new Uint8Array(await file.arrayBuffer());
    return { bytes, filename: file.name || null, nota, body: {} };
  }
  const json = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const body = json && typeof json === "object" ? json : {};
  const base64 = typeof body.base64 === "string" ? body.base64 : typeof body.archivoBase64 === "string" ? body.archivoBase64 : "";
  if (!base64) {
    throw new FichaError("Manda el archivo en multipart o base64");
  }
  const bytes = Uint8Array.from(Buffer.from(base64.replace(/^data:[^;]+;base64,/, ""), "base64"));
  const filename = typeof body.filename === "string" ? body.filename : null;
  const nota = typeof body.nota === "string" ? body.nota : null;
  return { bytes, filename, nota, body };
}
