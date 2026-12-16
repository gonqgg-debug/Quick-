import { createHash, randomUUID } from "node:crypto";
import { publishAgentEvent } from "@/lib/agent-events";
import { parseFormaPago, type Proveedor } from "@/lib/admin-compras-shared";
import { parseRnc } from "@/lib/compra-fiscal";
import { isUuid, normalizarDescripcion, type FacturaPresentacion } from "@/lib/facturas-shared";
import {
  contactoParaRol,
  diferencias,
  esEsquemaPendiente,
  FichaError,
  fotoDesdeBase64,
  mimeFoto,
  leerNotasProveedor,
  parseCalendario,
  parseCodigosBarras,
  parseContacto,
  parseFichaProducto,
  parsePresentacionExtra,
  validarNiveles,
  leerCanalesPedido,
  type CalendarioProveedor,
  type CodigoBarrasInput,
  type ContactoPublico,
  type DiaSemana,
  type FichaProductoPatch,
  type FuenteNivel,
  type RolContacto,
} from "@/lib/fichas-shared";
import { todayDayKey } from "@/lib/local-day";
import { getSupabaseAdminClient } from "@/lib/supabase";

const FOTO_BUCKET = "producto-fotos";
const FOTO_MAX = 4 * 1024 * 1024;

type Cambio = { campo: string; antes: unknown; despues: unknown; actor: string; creadoEn: string };

function num(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function uno<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

export async function registrarCambios(
  entidad: "producto" | "proveedor" | "presentacion" | "producto_proveedor" | "inventario",
  entidadId: string,
  actor: string,
  antes: Record<string, unknown>,
  despues: Record<string, unknown>
): Promise<void> {
  const filas = diferencias(antes, despues);
  if (!filas.length) {
    return;
  }
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.from("ficha_cambios").insert(
    filas.map((fila) => ({
      entidad,
      entidad_id: entidadId,
      actor,
      campo: fila.campo,
      antes: fila.antes,
      despues: fila.despues,
    }))
  );
  if (error) {
    throw error;
  }
}

async function cambiosDe(entidad: string, entidadId: string): Promise<Cambio[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("ficha_cambios")
    .select("campo, antes, despues, actor, creado_en")
    .eq("entidad", entidad)
    .eq("entidad_id", entidadId)
    .order("creado_en", { ascending: false })
    .limit(30);
  if (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
  return (data ?? []).map((row) => ({
    campo: String(row.campo),
    antes: row.antes ?? null,
    despues: row.despues ?? null,
    actor: String(row.actor),
    creadoEn: String(row.creado_en),
  }));
}

export async function resolverProductoId(clave: string): Promise<string> {
  const supabase = getSupabaseAdminClient();
  const columna = isUuid(clave) ? "id" : "codigo_odoo";
  const { data, error } = await supabase.from("products").select("id").eq(columna, clave).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data?.id) {
    throw new FichaError("No encontramos ese producto", 404);
  }
  return String(data.id);
}

type ProductoRow = Record<string, unknown>;

const PRODUCTO_FICHA =
  "id, nombre, descripcion, marca, categoria, precio, tasa_itbis, codigo_odoo, codigo_barras, activo, costo_manual, contenido, unidad_contenido, forma_venta, notas, minimo, maximo, multiplo_pedido, punto_reorden, nivel_fuente, existencia, existencia_contada_en";

function mapProducto(row: ProductoRow) {
  return {
    id: String(row.id),
    nombre: String(row.nombre ?? ""),
    descripcion: text(row.descripcion),
    marca: text(row.marca),
    categoria: String(row.categoria ?? ""),
    precio: num(row.precio),
    tasaItbis: num(row.tasa_itbis),
    codigoOdoo: text(row.codigo_odoo),
    codigoBarras: text(row.codigo_barras),
    activo: row.activo !== false,
    costo: num(row.costo_manual),
    contenido: num(row.contenido),
    unidadContenido: text(row.unidad_contenido),
    formaVenta: text(row.forma_venta) ?? "unidad",
    notas: text(row.notas),
    minimo: num(row.minimo),
    maximo: num(row.maximo),
    multiploPedido: num(row.multiplo_pedido),
    puntoReorden: num(row.punto_reorden),
    fuenteNivel: (text(row.nivel_fuente) ?? "manual") as FuenteNivel,
    existencia: num(row.existencia),
    stock: num(row.existencia),
    contadoEn: text(row.existencia_contada_en),
  };
}

async function filaProducto(id: string): Promise<ProductoRow> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("products").select(PRODUCTO_FICHA).eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese producto", 404);
  }
  return data as ProductoRow;
}

export async function leerFichaProducto(clave: string) {
  const id = await resolverProductoId(clave);
  const [row, codigos, fotos, presentaciones, proveedores, cambios] = await Promise.all([
    filaProducto(id),
    listarCodigos(id),
    listarFotos(id),
    listarPresentacionesProducto(id),
    listarRelaciones({ productoId: id }),
    cambiosDe("producto", id),
  ]);
  return { ...mapProducto(row), codigosBarras: codigos, fotos, presentaciones, proveedores, cambios };
}

async function listarCodigos(productoId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_codigos_barras")
    .select("codigo, tipo, presentacion_id")
    .eq("producto_id", productoId)
    .order("codigo");
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    codigo: String(row.codigo),
    tipo: String(row.tipo),
    presentacionId: text(row.presentacion_id),
  }));
}

async function listarPresentacionesProducto(productoId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_presentaciones")
    .select("id, proveedor_id, presentacion, unidades, codigo_barras, fuente, confirmado_por, confirmado_en, es_presentacion_compra, proveedores(nombre)")
    .eq("producto_id", productoId);
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => {
    const proveedor = uno(row.proveedores as { nombre?: string } | Array<{ nombre?: string }> | null);
    return {
      id: String(row.id),
      proveedorId: text(row.proveedor_id),
      proveedorNombre: text(proveedor?.nombre),
      presentacion: String(row.presentacion),
      unidades: num(row.unidades),
      codigoBarras: text(row.codigo_barras),
      fuente: text(row.fuente),
      confirmadoPor: text(row.confirmado_por),
      confirmadoEn: text(row.confirmado_en),
      esPresentacionCompra: row.es_presentacion_compra === true,
    };
  });
}

export async function actualizarFichaProducto(clave: string, body: Record<string, unknown>, actor: string) {
  const id = await resolverProductoId(clave);
  const { patch, codigosBarras } = parseFichaProducto(body);
  const antesRow = await filaProducto(id);
  const antes = mapProducto(antesRow);
  const codigosAntes = codigosBarras ? await listarCodigos(id) : null;
  validarNiveles(
    patch.minimo !== undefined ? patch.minimo : antes.minimo,
    patch.maximo !== undefined ? patch.maximo : antes.maximo,
    patch.puntoReorden !== undefined ? patch.puntoReorden : antes.puntoReorden
  );
  const payload = payloadProducto(patch);
  const supabase = getSupabaseAdminClient();
  if (patch.codigoOdoo) {
    const { data: ocupado, error: ocupadoError } = await supabase.from("products").select("id").eq("codigo_odoo", patch.codigoOdoo).maybeSingle();
    if (ocupadoError) {
      throw ocupadoError;
    }
    if (ocupado?.id && String(ocupado.id) !== id) {
      throw new FichaError("Ese código de Odoo ya está en otro producto", 409);
    }
  }
  if (Object.keys(payload).length) {
    const { error } = await supabase.from("products").update(payload).eq("id", id);
    if (error) {
      if ((error as { code?: string }).code === "23505" && /codigo_odoo/i.test(error.message)) {
        throw new FichaError("Ese código de Odoo ya está en otro producto", 409);
      }
      throw error;
    }
  }
  if (codigosBarras) {
    await reemplazarCodigos(id, codigosBarras, text(antesRow.codigo_barras));
  }
  const despuesRow = await filaProducto(id);
  await registrarCambios("producto", id, actor, planoProducto(antes), planoProducto(mapProducto(despuesRow)));
  if (codigosBarras && codigosAntes) {
    await registrarCambios("producto", id, actor, { codigosBarras: codigosAntes }, { codigosBarras });
  }
  const ficha = await leerFichaProducto(id);
  await publishAgentEvent("producto.actualizado", { id, codigoOdoo: ficha.codigoOdoo, nombre: ficha.nombre });
  return ficha;
}

function planoProducto(producto: ReturnType<typeof mapProducto>): Record<string, unknown> {
  return {
    nombre: producto.nombre,
    marca: producto.marca,
    categoria: producto.categoria,
    precio: producto.precio,
    tasaItbis: producto.tasaItbis,
    codigoBarras: producto.codigoBarras,
    codigoOdoo: producto.codigoOdoo,
    costo: producto.costo,
    contenido: producto.contenido,
    unidadContenido: producto.unidadContenido,
    formaVenta: producto.formaVenta,
    notas: producto.notas,
    minimo: producto.minimo,
    maximo: producto.maximo,
    puntoReorden: producto.puntoReorden,
    fuenteNivel: producto.fuenteNivel,
  };
}

function payloadProducto(patch: FichaProductoPatch): Record<string, unknown> {
  const payload: Record<string, unknown> = {};
  if (patch.nombre !== undefined) {
    payload.nombre = patch.nombre;
  }
  if (patch.precio !== undefined) {
    payload.precio = patch.precio;
  }
  if (patch.categoria !== undefined) {
    payload.categoria = patch.categoria;
  }
  if (patch.marca !== undefined) {
    payload.marca = patch.marca;
  }
  if (patch.codigoBarras !== undefined) {
    payload.codigo_barras = patch.codigoBarras;
  }
  if (patch.codigoOdoo !== undefined) {
    payload.codigo_odoo = patch.codigoOdoo;
  }
  if (patch.tasaItbis !== undefined) {
    payload.tasa_itbis = patch.tasaItbis;
  }
  if (patch.costo !== undefined) {
    payload.costo_manual = patch.costo;
    payload.costo_manual_fuente = patch.costo == null ? null : "admin";
    payload.costo_manual_en = patch.costo == null ? null : new Date().toISOString();
  }
  if (patch.contenido !== undefined) {
    payload.contenido = patch.contenido;
  }
  if (patch.unidadContenido !== undefined) {
    payload.unidad_contenido = patch.unidadContenido;
  }
  if (patch.formaVenta !== undefined) {
    payload.forma_venta = patch.formaVenta;
  }
  if (patch.notas !== undefined) {
    payload.notas = patch.notas;
  }
  if (patch.minimo !== undefined) {
    payload.minimo = patch.minimo;
  }
  if (patch.maximo !== undefined) {
    payload.maximo = patch.maximo;
  }
  if (patch.multiploPedido !== undefined) {
    payload.multiplo_pedido = patch.multiploPedido;
  }
  if (patch.puntoReorden !== undefined) {
    payload.punto_reorden = patch.puntoReorden;
  }
  if (patch.fuenteNivel !== undefined) {
    payload.nivel_fuente = patch.fuenteNivel;
  }
  return payload;
}

async function reemplazarCodigos(productoId: string, codigos: CodigoBarrasInput[], codigoPrincipal: string | null) {
  const supabase = getSupabaseAdminClient();
  for (const codigo of codigos) {
    if (codigoPrincipal && codigo.codigo === codigoPrincipal) {
      throw new FichaError(`El código ${codigo.codigo} ya es el de la unidad`);
    }
    if (codigo.presentacionId) {
      const { data, error } = await supabase.from("producto_presentaciones").select("id, producto_id").eq("id", codigo.presentacionId).maybeSingle();
      if (error) {
        throw error;
      }
      if (!data || data.producto_id !== productoId) {
        throw new FichaError("La presentación del código de barras no es de este producto");
      }
    }
    const { data: otro, error: otroError } = await supabase.from("producto_codigos_barras").select("producto_id").eq("codigo", codigo.codigo).maybeSingle();
    if (otroError) {
      throw otroError;
    }
    if (otro && otro.producto_id !== productoId) {
      throw new FichaError(`El código ${codigo.codigo} ya está en otro producto`, 409);
    }
  }
  const { error: borrarError } = await supabase.from("producto_codigos_barras").delete().eq("producto_id", productoId);
  if (borrarError) {
    throw borrarError;
  }
  if (!codigos.length) {
    return;
  }
  const { error } = await supabase.from("producto_codigos_barras").insert(
    codigos.map((codigo) => ({
      producto_id: productoId,
      codigo: codigo.codigo,
      tipo: codigo.tipo,
      presentacion_id: codigo.presentacionId,
    }))
  );
  if (error) {
    throw error;
  }
}

export async function listarFotos(productoId: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_fotos")
    .select("id, tipo, fecha, nombre, mime")
    .eq("producto_id", productoId)
    .order("fecha", { ascending: false });
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    tipo: String(row.tipo),
    fecha: String(row.fecha).slice(0, 10),
    nombre: text(row.nombre),
    mime: String(row.mime),
  }));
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

export async function guardarFotoProducto(
  clave: string,
  input: { bytes: Uint8Array; mime: string; sha256: string; tipo: string; fecha: string; nombre: string | null },
  actor: string
) {
  const productoId = await resolverProductoId(clave);
  const tipos = new Set(["frente", "codigo", "empaque", "estante"]);
  if (!tipos.has(input.tipo)) {
    throw new FichaError("El tipo de foto tiene que ser frente, codigo, empaque o estante");
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.fecha)) {
    throw new FichaError("La fecha de la foto tiene que ser YYYY-MM-DD");
  }
  const supabase = getSupabaseAdminClient();
  const { data: previa, error: previaError } = await supabase
    .from("producto_fotos")
    .select("id, tipo, fecha, nombre, mime")
    .eq("producto_id", productoId)
    .eq("sha256", input.sha256)
    .maybeSingle();
  if (previaError) {
    throw previaError;
  }
  if (previa?.id) {
    return {
      duplicada: true,
      foto: { id: String(previa.id), tipo: String(previa.tipo), fecha: String(previa.fecha).slice(0, 10), nombre: text(previa.nombre), mime: String(previa.mime) },
    };
  }
  await asegurarBucket();
  const extension = input.mime === "image/png" ? "png" : input.mime === "image/webp" ? "webp" : "jpg";
  const path = `${productoId}/${randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from(FOTO_BUCKET).upload(path, input.bytes, { contentType: input.mime, upsert: false });
  if (uploadError) {
    throw new FichaError("No pudimos guardar la foto");
  }
  const { data, error } = await supabase
    .from("producto_fotos")
    .insert({
      producto_id: productoId,
      tipo: input.tipo,
      fecha: input.fecha,
      sha256: input.sha256,
      mime: input.mime,
      nombre: input.nombre,
      storage_path: path,
    })
    .select("id, tipo, fecha, nombre, mime")
    .single();
  if (error) {
    await supabase.storage.from(FOTO_BUCKET).remove([path]);
    if (error.code === "23505") {
      const otra = await supabase.from("producto_fotos").select("id, tipo, fecha, nombre, mime").eq("producto_id", productoId).eq("sha256", input.sha256).maybeSingle();
      if (otra.data?.id) {
        return {
          duplicada: true,
          foto: {
            id: String(otra.data.id),
            tipo: String(otra.data.tipo),
            fecha: String(otra.data.fecha).slice(0, 10),
            nombre: text(otra.data.nombre),
            mime: String(otra.data.mime),
          },
        };
      }
    }
    throw error;
  }
  await registrarCambios("producto", productoId, actor, { foto: null }, { foto: `${input.tipo} ${input.fecha}` });
  await publishAgentEvent("producto.actualizado", { id: productoId, foto: String(data.id) });
  return {
    duplicada: false,
    foto: { id: String(data.id), tipo: String(data.tipo), fecha: String(data.fecha).slice(0, 10), nombre: text(data.nombre), mime: String(data.mime) },
  };
}

export function prepararFoto(base64: string, mime: string | null) {
  return fotoDesdeBase64(base64, mime);
}

export function prepararFotoBytes(bytes: Uint8Array, mime: string | null) {
  if (bytes.byteLength > FOTO_MAX) {
    throw new FichaError("La foto pasa de 4 MB");
  }
  const detectado = mimeFoto(bytes) ?? (mime === "image/png" || mime === "image/webp" || mime === "image/jpeg" ? mime : null);
  if (!detectado) {
    throw new FichaError("La foto tiene que ser JPG, PNG o WebP");
  }
  return { bytes, mime: detectado, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export async function borrarFotoProducto(clave: string, fotoId: string): Promise<void> {
  const productoId = await resolverProductoId(clave);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("producto_fotos").select("id, storage_path, producto_id").eq("id", fotoId).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data || data.producto_id !== productoId) {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const { error: deleteError } = await supabase.from("producto_fotos").delete().eq("id", fotoId).eq("producto_id", productoId);
  if (deleteError) {
    throw deleteError;
  }
  const path = typeof data.storage_path === "string" ? data.storage_path : "";
  if (path) {
    await supabase.storage.from(FOTO_BUCKET).remove([path]);
    const producto = await supabase.from("products").select("foto_url").eq("id", productoId).maybeSingle();
    const fotoUrl = producto.data && typeof producto.data.foto_url === "string" ? producto.data.foto_url : "";
    if (fotoUrl.includes(path)) {
      await supabase.from("products").update({ foto_url: null }).eq("id", productoId);
    }
  }
}

export async function abrirFotoProducto(clave: string, fotoId: string): Promise<{ bytes: Uint8Array; mime: string; nombre: string }> {
  const productoId = await resolverProductoId(clave);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("producto_fotos").select("storage_path, mime, nombre, producto_id").eq("id", fotoId).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data || data.producto_id !== productoId || typeof data.storage_path !== "string") {
    throw new FichaError("No encontramos esa foto", 404);
  }
  const archivo = await supabase.storage.from(FOTO_BUCKET).download(data.storage_path);
  if (archivo.error || !archivo.data) {
    throw new FichaError("No pudimos abrir la foto", 404);
  }
  return {
    bytes: new Uint8Array(await archivo.data.arrayBuffer()),
    mime: String(data.mime || "application/octet-stream"),
    nombre: text(data.nombre) ?? "foto",
  };
}

export type Relacion = {
  id: string;
  productoId: string;
  productoNombre: string | null;
  proveedorId: string;
  proveedorNombre: string | null;
  principal: boolean;
  codigoProveedor: string | null;
  descripcionesFactura: string[];
  presentacionCompraId: string | null;
  ultimoCosto: number | null;
  ultimaCompraEn: string | null;
  activo: boolean;
};

export async function listarRelaciones(filtro: { productoId?: string; proveedorId?: string }): Promise<Relacion[]> {
  if (filtro.productoId && !isUuid(filtro.productoId)) {
    throw new FichaError("productoId no es válido");
  }
  if (filtro.proveedorId && !isUuid(filtro.proveedorId)) {
    throw new FichaError("proveedorId no es válido");
  }
  const supabase = getSupabaseAdminClient();
  let query = supabase
    .from("producto_proveedor")
    .select("id, producto_id, proveedor_id, principal, codigo_proveedor, descripciones_factura, presentacion_compra_id, ultimo_costo, ultima_compra_en, activo, products(nombre), proveedores(nombre)")
    .order("principal", { ascending: false })
    .limit(1000);
  if (filtro.productoId) {
    query = query.eq("producto_id", filtro.productoId);
  }
  if (filtro.proveedorId) {
    query = query.eq("proveedor_id", filtro.proveedorId);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return (data ?? []).map(mapRelacion);
}

function mapRelacion(row: Record<string, unknown>): Relacion {
  const producto = uno(row.products as { nombre?: string } | Array<{ nombre?: string }> | null);
  const proveedor = uno(row.proveedores as { nombre?: string } | Array<{ nombre?: string }> | null);
  const descripciones = Array.isArray(row.descripciones_factura) ? row.descripciones_factura.map((item) => String(item)) : [];
  return {
    id: String(row.id),
    productoId: String(row.producto_id),
    productoNombre: text(producto?.nombre),
    proveedorId: String(row.proveedor_id),
    proveedorNombre: text(proveedor?.nombre),
    principal: row.principal === true,
    codigoProveedor: text(row.codigo_proveedor),
    descripcionesFactura: descripciones,
    presentacionCompraId: text(row.presentacion_compra_id),
    ultimoCosto: num(row.ultimo_costo),
    ultimaCompraEn: text(row.ultima_compra_en),
    activo: row.activo !== false,
  };
}

function normalizarAlias(lista: unknown): string[] {
  if (!Array.isArray(lista)) {
    throw new FichaError("descripcionesFactura tiene que ser una lista");
  }
  const alias: string[] = [];
  for (const item of lista) {
    const norm = normalizarDescripcion(typeof item === "string" ? item : null);
    if (norm && !alias.includes(norm)) {
      alias.push(norm);
    }
  }
  return alias;
}

export async function guardarRelacion(body: Record<string, unknown>, actor: string): Promise<Relacion> {
  const productoId = typeof body.productoId === "string" ? body.productoId.trim() : "";
  const proveedorId = typeof body.proveedorId === "string" ? body.proveedorId.trim() : "";
  if (!isUuid(productoId) || !isUuid(proveedorId)) {
    throw new FichaError("Manda productoId y proveedorId");
  }
  await resolverProductoId(productoId);
  await exigirProveedor(proveedorId);
  const supabase = getSupabaseAdminClient();
  const { data: existente, error: existenteError } = await supabase
    .from("producto_proveedor")
    .select("id, producto_id, proveedor_id, principal, codigo_proveedor, descripciones_factura, presentacion_compra_id, ultimo_costo, ultima_compra_en, activo")
    .eq("producto_id", productoId)
    .eq("proveedor_id", proveedorId)
    .maybeSingle();
  if (existenteError) {
    throw existenteError;
  }
  const descripcionesNuevas = "descripcionesFactura" in body ? normalizarAlias(body.descripcionesFactura) : [];
  const previas = Array.isArray(existente?.descripciones_factura) ? (existente.descripciones_factura as string[]) : [];
  const descripciones = Array.from(new Set([...previas, ...descripcionesNuevas]));
  const principal = body.principal === true || existente?.principal === true && body.principal !== false;
  if (principal) {
    await supabase.from("producto_proveedor").update({ principal: false }).eq("producto_id", productoId);
  }
  const row = {
    producto_id: productoId,
    proveedor_id: proveedorId,
    principal,
    codigo_proveedor: "codigoProveedor" in body ? text(body.codigoProveedor) : text(existente?.codigo_proveedor),
    descripciones_factura: descripciones,
    presentacion_compra_id:
      "presentacionCompraId" in body ? (typeof body.presentacionCompraId === "string" && isUuid(body.presentacionCompraId) ? body.presentacionCompraId : null) : text(existente?.presentacion_compra_id),
    activo: "activo" in body ? body.activo !== false : existente?.activo !== false,
    updated_at: new Date().toISOString(),
  };
  const escrito = existente?.id
    ? await supabase.from("producto_proveedor").update(row).eq("id", existente.id).select("id").single()
    : await supabase.from("producto_proveedor").insert(row).select("id").single();
  if (escrito.error || !escrito.data) {
    throw escrito.error ?? new FichaError("No pudimos guardar la relación");
  }
  await sincronizarIndiceAlias(proveedorId, productoId, descripciones, actor);
  const relacion = (await listarRelaciones({ productoId, proveedorId })).find((item) => item.id === String(escrito.data.id));
  if (!relacion) {
    throw new FichaError("No pudimos leer la relación");
  }
  await registrarCambios(
    "producto_proveedor",
    relacion.id,
    actor,
    existente
      ? { codigoProveedor: text(existente.codigo_proveedor), descripcionesFactura: previas, principal: existente.principal === true, activo: existente.activo !== false }
      : {},
    { codigoProveedor: relacion.codigoProveedor, descripcionesFactura: relacion.descripcionesFactura, principal: relacion.principal, activo: relacion.activo }
  );
  await publishAgentEvent("producto.actualizado", { id: productoId, proveedorId });
  return relacion;
}

export async function actualizarRelacion(id: string, body: Record<string, unknown>, actor: string): Promise<Relacion> {
  if (!isUuid(id)) {
    throw new FichaError("La relación no es válida", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("producto_proveedor").select("*").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos esa relación", 404);
  }
  const antes = mapRelacion(data as Record<string, unknown>);
  if (body.principal === true) {
    await supabase.from("producto_proveedor").update({ principal: false }).eq("producto_id", antes.productoId).neq("id", id);
  }
  const descripciones = "descripcionesFactura" in body ? normalizarAlias(body.descripcionesFactura) : antes.descripcionesFactura;
  const payload: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if ("principal" in body) {
    payload.principal = body.principal === true;
  }
  if ("codigoProveedor" in body) {
    payload.codigo_proveedor = text(body.codigoProveedor);
  }
  if ("descripcionesFactura" in body) {
    payload.descripciones_factura = descripciones;
  }
  if ("presentacionCompraId" in body) {
    const presentacionId = typeof body.presentacionCompraId === "string" ? body.presentacionCompraId.trim() : "";
    payload.presentacion_compra_id = presentacionId && isUuid(presentacionId) ? presentacionId : null;
  }
  if ("activo" in body) {
    payload.activo = body.activo !== false;
  }
  const { error: updateError } = await supabase.from("producto_proveedor").update(payload).eq("id", id);
  if (updateError) {
    throw updateError;
  }
  if ("descripcionesFactura" in body) {
    await sincronizarIndiceAlias(antes.proveedorId, antes.productoId, descripciones, actor);
  }
  const relacion = (await listarRelaciones({ productoId: antes.productoId, proveedorId: antes.proveedorId })).find((item) => item.id === id);
  if (!relacion) {
    throw new FichaError("No encontramos esa relación", 404);
  }
  await registrarCambios("producto_proveedor", id, actor, {
    principal: antes.principal,
    codigoProveedor: antes.codigoProveedor,
    descripcionesFactura: antes.descripcionesFactura,
    presentacionCompraId: antes.presentacionCompraId,
    activo: antes.activo,
  }, {
    principal: relacion.principal,
    codigoProveedor: relacion.codigoProveedor,
    descripcionesFactura: relacion.descripcionesFactura,
    presentacionCompraId: relacion.presentacionCompraId,
    activo: relacion.activo,
  });
  await publishAgentEvent("producto.actualizado", { id: antes.productoId, proveedorId: antes.proveedorId });
  return relacion;
}

export async function borrarRelacion(id: string, actor: string): Promise<void> {
  if (!isUuid(id)) {
    throw new FichaError("La relación no es válida", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("producto_proveedor").select("id, producto_id, proveedor_id, descripciones_factura").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos esa relación", 404);
  }
  await sincronizarIndiceAlias(String(data.proveedor_id), String(data.producto_id), [], actor);
  const { error: deleteError } = await supabase.from("producto_proveedor").delete().eq("id", id);
  if (deleteError) {
    throw deleteError;
  }
  await registrarCambios("producto_proveedor", id, actor, { descripcionesFactura: data.descripciones_factura ?? [] }, { descripcionesFactura: null });
  await publishAgentEvent("producto.actualizado", { id: String(data.producto_id), proveedorId: String(data.proveedor_id) });
}

async function sincronizarIndiceAlias(proveedorId: string, productoId: string, descripciones: string[], actor: string) {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("catalogo_alias").select("id, descripcion_norm, producto_id").eq("proveedor_id", proveedorId);
  if (error) {
    throw error;
  }
  const quieren = new Set(descripciones);
  for (const row of data ?? []) {
    if (row.producto_id === productoId && !quieren.has(String(row.descripcion_norm))) {
      await supabase.from("catalogo_alias").delete().eq("id", row.id);
    }
  }
  const ahora = new Date().toISOString();
  for (const norm of descripciones) {
    const actual = (data ?? []).find((row) => row.descripcion_norm === norm);
    if (actual?.id) {
      if (actual.producto_id !== productoId) {
        await supabase.from("catalogo_alias").update({ producto_id: productoId, confirmado_por: actor, updated_at: ahora }).eq("id", actual.id);
      }
      continue;
    }
    const { error: insertError } = await supabase.from("catalogo_alias").insert({
      proveedor_id: proveedorId,
      descripcion_norm: norm,
      producto_id: productoId,
      confirmado_por: actor,
    });
    if (insertError && insertError.code !== "23505") {
      throw insertError;
    }
  }
}

/** El índice catalogo_alias ya lo escribió guardarAlias. Aquí se suma el alias a la ficha del proveedor. */
export async function anexarAliasRelacion(proveedorId: string, productoId: string, descripcionNorm: string): Promise<void> {
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("producto_proveedor")
      .select("id, descripciones_factura")
      .eq("producto_id", productoId)
      .eq("proveedor_id", proveedorId)
      .maybeSingle();
    if (error) {
      throw error;
    }
    const previas = Array.isArray(data?.descripciones_factura) ? (data.descripciones_factura as string[]) : [];
    if (previas.includes(descripcionNorm)) {
      return;
    }
    const descripciones = [...previas, descripcionNorm];
    if (data?.id) {
      const { error: updateError } = await supabase.from("producto_proveedor").update({ descripciones_factura: descripciones }).eq("id", data.id);
      if (updateError) {
        throw updateError;
      }
      return;
    }
    const { error: insertError } = await supabase.from("producto_proveedor").insert({
      producto_id: productoId,
      proveedor_id: proveedorId,
      descripciones_factura: descripciones,
      activo: true,
    });
    if (insertError && insertError.code !== "23505") {
      throw insertError;
    }
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
}

export async function productosDeAlias(proveedorId: string, descripcionNorm: string): Promise<string[]> {
  try {
    const supabase = getSupabaseAdminClient();
    const [relacion, alias] = await Promise.all([
      supabase
        .from("producto_proveedor")
        .select("producto_id")
        .eq("proveedor_id", proveedorId)
        .eq("activo", true)
        .contains("descripciones_factura", [descripcionNorm]),
      supabase.from("catalogo_alias").select("producto_id").eq("proveedor_id", proveedorId).eq("descripcion_norm", descripcionNorm),
    ]);
    if (relacion.error) {
      throw relacion.error;
    }
    if (alias.error && !esEsquemaPendiente(alias.error)) {
      throw alias.error;
    }
    const ids = new Set<string>();
    for (const row of [...(relacion.data ?? []), ...(alias.data ?? [])]) {
      const id = String(row.producto_id ?? "");
      if (id) {
        ids.add(id);
      }
    }
    return Array.from(ids);
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function productosPorCodigoProveedor(proveedorId: string, codigo: string): Promise<string[]> {
  const limpio = codigo.trim();
  if (!limpio) {
    return [];
  }
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("producto_proveedor")
      .select("producto_id")
      .eq("proveedor_id", proveedorId)
      .eq("codigo_proveedor", limpio)
      .eq("activo", true);
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => String(row.producto_id));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function productosPorBarrasCaja(codigo: string): Promise<string[]> {
  const limpio = codigo.trim();
  if (!limpio) {
    return [];
  }
  try {
    const supabase = getSupabaseAdminClient();
    const [barras, presentaciones] = await Promise.all([
      supabase.from("producto_codigos_barras").select("producto_id").eq("codigo", limpio).eq("tipo", "caja"),
      supabase.from("producto_presentaciones").select("producto_id").eq("codigo_barras", limpio),
    ]);
    if (barras.error && !esEsquemaPendiente(barras.error)) {
      throw barras.error;
    }
    if (presentaciones.error && !/codigo_barras/i.test(presentaciones.error.message) && !esEsquemaPendiente(presentaciones.error)) {
      throw presentaciones.error;
    }
    const ids = new Set<string>();
    for (const row of barras.data ?? []) {
      ids.add(String(row.producto_id));
    }
    for (const row of presentaciones.data ?? []) {
      ids.add(String(row.producto_id));
    }
    return Array.from(ids);
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function unidadesPresentacionCompra(
  productoId: string,
  proveedorId: string
): Promise<{ presentacion: FacturaPresentacion; unidades: number } | null> {
  try {
    const supabase = getSupabaseAdminClient();
    const relacion = await supabase
      .from("producto_proveedor")
      .select("presentacion_compra_id")
      .eq("producto_id", productoId)
      .eq("proveedor_id", proveedorId)
      .eq("activo", true)
      .maybeSingle();
    if (relacion.error) {
      if (esEsquemaPendiente(relacion.error)) {
        return null;
      }
      throw relacion.error;
    }
    const presentacionId = text(relacion.data?.presentacion_compra_id);
    if (presentacionId) {
      const fila = await supabase.from("producto_presentaciones").select("presentacion, unidades").eq("id", presentacionId).maybeSingle();
      if (fila.error) {
        throw fila.error;
      }
      const unidades = num(fila.data?.unidades);
      const presentacion = text(fila.data?.presentacion) as FacturaPresentacion | null;
      if (presentacion && unidades != null && unidades > 0) {
        return { presentacion, unidades };
      }
    }
    const marcada = await supabase
      .from("producto_presentaciones")
      .select("presentacion, unidades")
      .eq("producto_id", productoId)
      .eq("proveedor_id", proveedorId)
      .eq("es_presentacion_compra", true)
      .limit(1)
      .maybeSingle();
    if (marcada.error) {
      if (/es_presentacion_compra/i.test(marcada.error.message) || esEsquemaPendiente(marcada.error)) {
        return null;
      }
      throw marcada.error;
    }
    const unidades = num(marcada.data?.unidades);
    const presentacion = text(marcada.data?.presentacion) as FacturaPresentacion | null;
    if (presentacion && unidades != null && unidades > 0) {
      return { presentacion, unidades };
    }
    return null;
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return null;
    }
    throw error;
  }
}

export async function actualizarCostoRecepcion(productoId: string, proveedorId: string, costo: number | null, cuando: string): Promise<void> {
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase.from("producto_proveedor").select("id").eq("producto_id", productoId).eq("proveedor_id", proveedorId).maybeSingle();
    if (error) {
      throw error;
    }
    const payload: Record<string, unknown> = { ultima_compra_en: cuando };
    if (costo != null && costo > 0) {
      payload.ultimo_costo = costo;
    }
    if (data?.id) {
      await supabase.from("producto_proveedor").update(payload).eq("id", data.id);
      return;
    }
    await supabase.from("producto_proveedor").insert({
      producto_id: productoId,
      proveedor_id: proveedorId,
      ultima_compra_en: cuando,
      ultimo_costo: costo != null && costo > 0 ? costo : null,
      activo: true,
    });
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
}

const CALENDARIO_VACIO: CalendarioProveedor = {
  diasPedido: [],
  diasEntrega: [],
  leadTimeDias: null,
  frecuenciaDias: null,
  canalPedido: [],
  pedidoMinimo: null,
  pedidoMinimoMonto: null,
  pedidoMinimoCajas: null,
  entregaFacturaConsolidada: false,
};

const CALENDARIO_SELECT =
  "dias_pedido, dias_entrega, lead_time_dias, frecuencia_dias, canal_pedido, pedido_minimo, pedido_minimo_monto, pedido_minimo_cajas, entrega_factura_consolidada";
const CALENDARIO_SELECT_BASE =
  "dias_pedido, dias_entrega, lead_time_dias, frecuencia_dias, canal_pedido, pedido_minimo, entrega_factura_consolidada";

function mapCalendario(row: Record<string, unknown> | null): CalendarioProveedor {
  if (!row) {
    return CALENDARIO_VACIO;
  }
  const dias = (value: unknown): DiaSemana[] => (Array.isArray(value) ? value.map((item) => String(item) as DiaSemana) : []);
  const monto = num(row.pedido_minimo_monto) ?? num(row.pedido_minimo);
  return {
    diasPedido: dias(row.dias_pedido),
    diasEntrega: dias(row.dias_entrega),
    leadTimeDias: num(row.lead_time_dias),
    frecuenciaDias: num(row.frecuencia_dias),
    canalPedido: leerCanalesPedido(row.canal_pedido),
    pedidoMinimo: monto,
    pedidoMinimoMonto: monto,
    pedidoMinimoCajas: num(row.pedido_minimo_cajas),
    entregaFacturaConsolidada: row.entrega_factura_consolidada === true,
  };
}

async function leerCalendarioProveedor(id: string) {
  const supabase = getSupabaseAdminClient();
  const completo = await supabase.from("proveedores").select(CALENDARIO_SELECT).eq("id", id).maybeSingle();
  if (completo.error && /pedido_minimo_monto|pedido_minimo_cajas|schema cache/i.test(completo.error.message)) {
    return supabase.from("proveedores").select(CALENDARIO_SELECT_BASE).eq("id", id).maybeSingle();
  }
  return completo;
}

async function exigirProveedor(id: string): Promise<Proveedor> {
  const { getProveedorById } = await import("@/lib/admin-compras");
  if (!isUuid(id)) {
    throw new FichaError("No encontramos ese proveedor", 404);
  }
  const proveedor = await getProveedorById(id);
  if (!proveedor) {
    throw new FichaError("No encontramos ese proveedor", 404);
  }
  return proveedor;
}

export async function fichaProveedorPublica(id: string, rol: string) {
  const proveedor = await exigirProveedor(id);
  const [calendarioRow, contactos] = await Promise.all([
    leerCalendarioProveedor(id),
    listarContactos(id, rol),
  ]);
  const calendario = calendarioRow.error && esEsquemaPendiente(calendarioRow.error) ? CALENDARIO_VACIO : mapCalendario((calendarioRow.data ?? null) as Record<string, unknown> | null);
  if (calendarioRow.error && !esEsquemaPendiente(calendarioRow.error)) {
    throw calendarioRow.error;
  }
  return { ...proveedor, calendario, contactos };
}

export async function leerProveedorFicha(id: string, rol: string) {
  const ficha = await fichaProveedorPublica(id, rol);
  const cambios = await cambiosDe("proveedor", id);
  return { ...ficha, cambios };
}

export async function actualizarProveedorFicha(id: string, body: Record<string, unknown>, actor: string) {
  const antes = await leerProveedorFicha(id, "rodrigo");
  const { updateProveedor } = await import("@/lib/admin-compras");
  const base: Partial<Omit<Proveedor, "id">> = {};
  if ("nombre" in body) {
    const nombre = text(body.nombre);
    if (!nombre) {
      throw new FichaError("El nombre no puede quedar vacío");
    }
    base.nombre = nombre;
  }
  if ("rnc" in body) {
    if (body.rnc == null || body.rnc === "") {
      base.rnc = null;
    } else {
      const parsed = parseRnc(body.rnc);
      if (!parsed.ok) {
        throw new FichaError(parsed.message);
      }
      base.rnc = parsed.rnc;
    }
  }
  if ("tieneCredito" in body) {
    base.tieneCredito = body.tieneCredito === true;
  }
  if ("diasCredito" in body) {
    const dias = num(body.diasCredito);
    if (dias == null || dias < 0 || !Number.isInteger(dias)) {
      throw new FichaError("Los días de crédito no son válidos");
    }
    base.diasCredito = dias;
  }
  if ("formaPago" in body) {
    if (body.formaPago == null || body.formaPago === "") {
      base.formaPago = null;
    } else {
      const forma = parseFormaPago(body.formaPago);
      if (!forma) {
        throw new FichaError("La forma de pago tiene que ser efectivo, transferencia o mixto");
      }
      base.formaPago = forma;
    }
  }
  if ("notas" in body) {
    base.notas = leerNotasProveedor(body.notas);
  }
  if (Object.keys(base).length) {
    await updateProveedor(id, base);
  }
  const calendario = parseCalendario(body);
  if (Object.keys(calendario).length) {
    const payload: Record<string, unknown> = {};
    if (calendario.diasPedido) {
      payload.dias_pedido = calendario.diasPedido;
    }
    if (calendario.diasEntrega) {
      payload.dias_entrega = calendario.diasEntrega;
    }
    if ("leadTimeDias" in calendario) {
      payload.lead_time_dias = calendario.leadTimeDias;
    }
    if ("frecuenciaDias" in calendario) {
      payload.frecuencia_dias = calendario.frecuenciaDias;
    }
    if ("canalPedido" in calendario) {
      payload.canal_pedido = calendario.canalPedido?.length ? calendario.canalPedido.join(",") : null;
    }
    if ("pedidoMinimoMonto" in calendario || "pedidoMinimo" in calendario) {
      payload.pedido_minimo = calendario.pedidoMinimoMonto ?? calendario.pedidoMinimo;
      payload.pedido_minimo_monto = calendario.pedidoMinimoMonto ?? calendario.pedidoMinimo;
    }
    if ("pedidoMinimoCajas" in calendario) {
      payload.pedido_minimo_cajas = calendario.pedidoMinimoCajas;
    }
    if ("entregaFacturaConsolidada" in calendario) {
      payload.entrega_factura_consolidada = calendario.entregaFacturaConsolidada;
    }
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.from("proveedores").update(payload).eq("id", id);
    if (error) {
      throw error;
    }
    if (!Object.keys(base).length) {
      await publishAgentEvent("proveedor.actualizado", { id, nombre: antes.nombre });
    }
  }
  if (!Object.keys(base).length && !Object.keys(calendario).length) {
    throw new FichaError("No hay cambios");
  }
  const despues = await leerProveedorFicha(id, actor);
  await registrarCambios("proveedor", id, actor, {
    nombre: antes.nombre,
    rnc: antes.rnc,
    tieneCredito: antes.tieneCredito,
    diasCredito: antes.diasCredito,
    formaPago: antes.formaPago,
    notas: antes.notas,
    ...antes.calendario,
  }, {
    nombre: despues.nombre,
    rnc: despues.rnc,
    tieneCredito: despues.tieneCredito,
    diasCredito: despues.diasCredito,
    formaPago: despues.formaPago,
    notas: despues.notas,
    ...despues.calendario,
  });
  return despues;
}

type ContactoRow = {
  id: string;
  nombre: string;
  telefono: string | null;
  whatsapp: string | null;
  rol: RolContacto | null;
  lineasMarcas: string | null;
  principal: boolean;
};

async function filasContacto(proveedorId: string): Promise<ContactoRow[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("proveedor_contactos")
    .select("id, nombre, telefono, whatsapp, rol, lineas_marcas, principal")
    .eq("proveedor_id", proveedorId)
    .order("principal", { ascending: false });
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    nombre: String(row.nombre),
    telefono: text(row.telefono),
    whatsapp: text(row.whatsapp),
    rol: text(row.rol) as RolContacto | null,
    lineasMarcas: text(row.lineas_marcas),
    principal: row.principal === true,
  }));
}

export async function listarContactos(proveedorId: string, rol: string): Promise<ContactoPublico[]> {
  try {
    const filas = await filasContacto(proveedorId);
    return filas.map((fila) => contactoParaRol(fila, rol));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function crearContacto(proveedorId: string, body: Record<string, unknown>, actor: string) {
  await exigirProveedor(proveedorId);
  const entrada = parseContacto(body, false);
  if (entrada.principal) {
    const supabase = getSupabaseAdminClient();
    await supabase.from("proveedor_contactos").update({ principal: false }).eq("proveedor_id", proveedorId);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("proveedor_contactos")
    .insert({
      proveedor_id: proveedorId,
      nombre: entrada.nombre,
      telefono: entrada.telefono ?? null,
      whatsapp: entrada.whatsapp ?? null,
      rol: entrada.rol ?? null,
      lineas_marcas: entrada.lineasMarcas ?? null,
      principal: entrada.principal === true,
    })
    .select("id")
    .single();
  if (error || !data) {
    throw error ?? new FichaError("No pudimos guardar el contacto");
  }
  await registrarCambios("proveedor", proveedorId, actor, {}, { contacto: entrada.nombre ?? "" });
  await publishAgentEvent("proveedor.actualizado", { id: proveedorId, contactoId: String(data.id) });
  const filas = await filasContacto(proveedorId);
  const creado = filas.find((fila) => fila.id === String(data.id));
  if (!creado) {
    throw new FichaError("No pudimos leer el contacto");
  }
  return contactoParaRol(creado, actor);
}

export async function actualizarContacto(proveedorId: string, contactoId: string, body: Record<string, unknown>, actor: string) {
  await exigirProveedor(proveedorId);
  const entrada = parseContacto(body, true);
  const supabase = getSupabaseAdminClient();
  const { data: previo, error: previoError } = await supabase.from("proveedor_contactos").select("*").eq("id", contactoId).eq("proveedor_id", proveedorId).maybeSingle();
  if (previoError) {
    throw previoError;
  }
  if (!previo) {
    throw new FichaError("No encontramos ese contacto", 404);
  }
  if (entrada.principal) {
    await supabase.from("proveedor_contactos").update({ principal: false }).eq("proveedor_id", proveedorId).neq("id", contactoId);
  }
  const payload: Record<string, unknown> = {};
  if (entrada.nombre !== undefined) {
    payload.nombre = entrada.nombre;
  }
  if ("telefono" in entrada) {
    payload.telefono = entrada.telefono;
  }
  if ("whatsapp" in entrada) {
    payload.whatsapp = entrada.whatsapp;
  }
  if ("rol" in entrada) {
    payload.rol = entrada.rol;
  }
  if ("lineasMarcas" in entrada) {
    payload.lineas_marcas = entrada.lineasMarcas;
  }
  if ("principal" in entrada) {
    payload.principal = entrada.principal;
  }
  const { error } = await supabase.from("proveedor_contactos").update(payload).eq("id", contactoId);
  if (error) {
    throw error;
  }
  await registrarCambios("proveedor", proveedorId, actor, { contacto: text(previo.nombre) }, { contacto: entrada.nombre ?? text(previo.nombre) });
  await publishAgentEvent("proveedor.actualizado", { id: proveedorId, contactoId });
  const filas = await filasContacto(proveedorId);
  const actual = filas.find((fila) => fila.id === contactoId);
  if (!actual) {
    throw new FichaError("No encontramos ese contacto", 404);
  }
  return contactoParaRol(actual, actor);
}

export async function borrarContacto(proveedorId: string, contactoId: string, actor: string) {
  await exigirProveedor(proveedorId);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("proveedor_contactos").select("nombre").eq("id", contactoId).eq("proveedor_id", proveedorId).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese contacto", 404);
  }
  const { error: deleteError } = await supabase.from("proveedor_contactos").delete().eq("id", contactoId);
  if (deleteError) {
    throw deleteError;
  }
  await registrarCambios("proveedor", proveedorId, actor, { contacto: text(data.nombre) }, { contacto: null });
  await publishAgentEvent("proveedor.actualizado", { id: proveedorId, contactoId });
}

export async function adjuntarFichaProveedores<T extends { id: string }>(proveedores: T[], rol: string) {
  if (!proveedores.length) {
    return proveedores.map((proveedor) => ({ ...proveedor, calendario: CALENDARIO_VACIO, contactos: [] as ContactoPublico[] }));
  }
  try {
    const supabase = getSupabaseAdminClient();
    const ids = proveedores.map((proveedor) => proveedor.id);
    const calendarioCompleto = await supabase.from("proveedores").select(`id, ${CALENDARIO_SELECT}`).in("id", ids);
    const calendario =
      calendarioCompleto.error && /pedido_minimo_monto|pedido_minimo_cajas|schema cache/i.test(calendarioCompleto.error.message)
        ? await supabase.from("proveedores").select(`id, ${CALENDARIO_SELECT_BASE}`).in("id", ids)
        : calendarioCompleto;
    const contactos = await supabase.from("proveedor_contactos").select("id, proveedor_id, nombre, telefono, whatsapp, rol, lineas_marcas, principal").in("proveedor_id", ids);
    if (calendario.error && esEsquemaPendiente(calendario.error)) {
      return proveedores.map((proveedor) => ({ ...proveedor, calendario: CALENDARIO_VACIO, contactos: [] as ContactoPublico[] }));
    }
    if (calendario.error) {
      throw calendario.error;
    }
    if (contactos.error && !esEsquemaPendiente(contactos.error)) {
      throw contactos.error;
    }
    const porId = new Map((calendario.data ?? []).map((row) => [String(row.id), mapCalendario(row as Record<string, unknown>)]));
    const porProveedor = new Map<string, ContactoPublico[]>();
    for (const row of contactos.data ?? []) {
      const proveedorId = String(row.proveedor_id);
      const lista = porProveedor.get(proveedorId) ?? [];
      lista.push(
        contactoParaRol(
          {
            id: String(row.id),
            nombre: String(row.nombre),
            telefono: text(row.telefono),
            whatsapp: text(row.whatsapp),
            rol: text(row.rol) as RolContacto | null,
            lineasMarcas: text(row.lineas_marcas),
            principal: row.principal === true,
          },
          rol
        )
      );
      porProveedor.set(proveedorId, lista);
    }
    return proveedores.map((proveedor) => ({
      ...proveedor,
      calendario: porId.get(proveedor.id) ?? CALENDARIO_VACIO,
      contactos: porProveedor.get(proveedor.id) ?? [],
    }));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return proveedores.map((proveedor) => ({ ...proveedor, calendario: CALENDARIO_VACIO, contactos: [] as ContactoPublico[] }));
    }
    throw error;
  }
}

export async function fichaParaAdmin(productoId: string) {
  try {
    const row = await filaProducto(productoId);
    const producto = mapProducto(row);
    const [codigos, fotos, proveedores] = await Promise.all([listarCodigos(productoId), listarFotos(productoId), listarRelaciones({ productoId })]);
    return {
      contenido: producto.contenido,
      unidadContenido: producto.unidadContenido,
      formaVenta: producto.formaVenta,
      notas: producto.notas,
      minimo: producto.minimo,
      maximo: producto.maximo,
      puntoReorden: producto.puntoReorden,
      fuenteNivel: producto.fuenteNivel,
      existencia: producto.existencia,
      contadoEn: producto.contadoEn,
      codigosBarras: codigos,
      fotos,
      proveedores: proveedores.map((item) => ({
        id: item.id,
        proveedorId: item.proveedorId,
        nombre: item.proveedorNombre ?? item.proveedorId,
        principal: item.principal,
        codigoProveedor: item.codigoProveedor,
        descripcionesFactura: item.descripcionesFactura,
        ultimoCosto: item.ultimoCosto,
        ultimaCompraEn: item.ultimaCompraEn,
        activo: item.activo,
        presentacionCompraId: item.presentacionCompraId,
      })),
    };
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return null;
    }
    throw error;
  }
}

export function columnasPresentacionExtra(body: Record<string, unknown>): Record<string, unknown> {
  const extra = parsePresentacionExtra(body);
  const row: Record<string, unknown> = {};
  if ("codigoBarras" in extra) {
    row.codigo_barras = extra.codigoBarras ?? null;
  }
  if ("fuente" in extra) {
    row.fuente = extra.fuente ?? null;
  }
  if ("confirmadoEn" in extra) {
    row.confirmado_en = extra.confirmadoEn;
  }
  if ("esPresentacionCompra" in extra) {
    row.es_presentacion_compra = extra.esPresentacionCompra === true;
  }
  return row;
}

export { parseCodigosBarras, todayDayKey };
