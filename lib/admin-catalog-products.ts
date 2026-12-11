import { publishAgentEvent } from "@/lib/agent-events";
import { fichaParaAdmin } from "@/lib/fichas";
import { listarFotosInternas } from "@/lib/fotos-internas";
import { esEsquemaPendiente } from "@/lib/fichas-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";
import { toMoney } from "@/lib/money";
import { parsePrice } from "@/lib/catalog-import";
import { FACTURA_PRESENTACIONES, isUuid, labelOf } from "@/lib/facturas-shared";
import type {
  AdminCatalogCompra,
  AdminCatalogComercial,
  AdminCatalogConteos,
  AdminCatalogPresentacion,
  AdminCatalogProduct,
  AdminCatalogProductDetalle,
  AdminCatalogProductFilters,
  AdminCatalogProductList,
  AdminCatalogProveedor,
  CatalogoEstado,
  CostoManualFuente,
} from "@/lib/admin-catalog-products-shared";
import {
  CATALOG_PRODUCTS_PAGE_SIZE,
  elegirCosto,
  etiquetaCostoFuente,
  isUncategorized,
  margenDe,
  recorteDescripcion,
} from "@/lib/admin-catalog-products-shared";

export { CATALOG_PRODUCTS_PAGE_SIZE } from "@/lib/admin-catalog-products-shared";
export type {
  AdminCatalogCompra,
  AdminCatalogComercial,
  AdminCatalogConteos,
  AdminCatalogPresentacion,
  AdminCatalogProduct,
  AdminCatalogProductDetalle,
  AdminCatalogProductFilters,
  AdminCatalogProductList,
  AdminCatalogProveedor,
  CatalogoEstado,
} from "@/lib/admin-catalog-products-shared";

const SELECT_FIELDS =
  "id, nombre, descripcion, marca, categoria, precio, tasa_itbis, codigo_odoo, codigo_barras, foto_url, activo, costo_manual, costo_manual_fuente, costo_manual_en";
const EXPORT_MAX = 5000;
const BATCH_MAX = 2000;
const IDS_MAX = 2000;
const NOT_IN_MAX = 80;
const COSTO_CHUNK = 100;

type QueryResult = { data: unknown[] | null; error: { message?: string } | null; count: number | null };

type FilterQuery = PromiseLike<QueryResult> & {
  or: (value: string) => FilterQuery;
  eq: (column: string, value: unknown) => FilterQuery;
  not: (column: string, op: string, value: string) => FilterQuery;
  in: (column: string, values: readonly string[]) => FilterQuery;
  order: (column: string, options: { ascending: boolean }) => FilterQuery;
  range: (from: number, to: number) => FilterQuery;
};

function asQuery(query: unknown): FilterQuery {
  return query as FilterQuery;
}

type ProductRow = {
  id: string;
  nombre: string;
  descripcion: string | null;
  marca: string | null;
  categoria: string;
  precio: number | string;
  tasa_itbis: number | string | null;
  codigo_odoo: string | null;
  codigo_barras: string | null;
  foto_url: string | null;
  activo: boolean;
  costo_manual: number | string | null;
  costo_manual_fuente: string | null;
  costo_manual_en: string | null;
};

type LineaCompra = {
  productoId: string;
  facturaId: string;
  fecha: string;
  instante: string;
  costo: number | null;
  proveedorId: string | null;
  proveedorNombre: string | null;
};

type ResumenProducto = {
  costo: number | null;
  costoEn: string | null;
  costoClave: string | null;
  proveedores: AdminCatalogProveedor[];
  compra: AdminCatalogCompra | null;
};

function sanitizeSearch(raw: string): string {
  return raw
    .trim()
    .replace(/[%_,()]/g, " ")
    .replace(/\s+/g, " ")
    .slice(0, 80);
}

function num(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function text(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed || null;
}

function uno<T>(value: T | T[] | null | undefined): T | null {
  if (Array.isArray(value)) {
    return value[0] ?? null;
  }
  return value ?? null;
}

function fuenteManual(value: unknown): CostoManualFuente | null {
  return value === "odoo" || value === "admin" ? value : null;
}

function vacioComercial(): Pick<
  AdminCatalogProduct,
  | "costo"
  | "costoEn"
  | "costoFuente"
  | "costoFactura"
  | "costoFacturaEn"
  | "costoFacturaClave"
  | "costoManual"
  | "costoManualEn"
  | "costoManualFuente"
  | "margen"
  | "proveedores"
> {
  return {
    costo: null,
    costoEn: null,
    costoFuente: null,
    costoFactura: null,
    costoFacturaEn: null,
    costoFacturaClave: null,
    costoManual: null,
    costoManualEn: null,
    costoManualFuente: null,
    margen: null,
    proveedores: [],
  };
}

function tasaItbisDe(value: unknown): number {
  const number = num(value);
  return number === 0 || number === 16 || number === 18 ? number : 18;
}

function mapRow(row: ProductRow): AdminCatalogProduct {
  const precio = toMoney(row.precio);
  return {
    id: String(row.id),
    nombre: String(row.nombre),
    descripcion: text(row.descripcion),
    marca: row.marca ? String(row.marca) : null,
    categoria: String(row.categoria ?? ""),
    precio,
    tasaItbis: tasaItbisDe(row.tasa_itbis),
    codigoOdoo: row.codigo_odoo ? String(row.codigo_odoo) : null,
    codigoBarras: row.codigo_barras ? String(row.codigo_barras) : null,
    fotoUrl: row.foto_url ? String(row.foto_url) : null,
    activo: Boolean(row.activo),
    ...vacioComercial(),
    costoManual: num(row.costo_manual),
    costoManualEn: text(row.costo_manual_en),
    costoManualFuente: fuenteManual(row.costo_manual_fuente),
  };
}

function aplicarResumen(product: AdminCatalogProduct, resumen: ResumenProducto | undefined): AdminCatalogProduct {
  const facturaCosto = resumen?.costo ?? null;
  const elegido = elegirCosto({
    facturaCosto,
    facturaEn: resumen?.costoClave ?? resumen?.costoEn ?? null,
    manualCosto: product.costoManual,
    manualEn: product.costoManualEn,
    manualFuente: product.costoManualFuente,
  });
  const costoEn = elegido.en ? elegido.en.slice(0, 10) : null;
  return {
    ...product,
    costo: elegido.costo,
    costoEn,
    costoFuente: elegido.fuente,
    costoFactura: facturaCosto,
    costoFacturaEn: resumen?.costoEn ?? null,
    costoFacturaClave: resumen?.costoClave ?? null,
    margen: margenDe(product.precio, elegido.costo, product.tasaItbis),
    proveedores: resumen?.proveedores ?? [],
  };
}

export function parseCatalogProductFilters(params: URLSearchParams): AdminCatalogProductFilters {
  const estadoRaw = params.get("estado");
  const pageRaw = Number(params.get("page") || "1");
  const estado: CatalogoEstado =
    estadoRaw === "activo" || estadoRaw === "inactivo" || estadoRaw === "sin_costo" ? estadoRaw : "todos";
  return {
    q: params.get("q")?.trim() ?? "",
    categoria: params.get("categoria")?.trim() ?? "",
    estado,
    page: Number.isInteger(pageRaw) && pageRaw > 0 ? pageRaw : 1,
  };
}

function applyListFilters(query: FilterQuery, filters: AdminCatalogProductFilters): FilterQuery {
  const q = sanitizeSearch(filters.q);
  let next = query;
  if (q) {
    next = next.or(
      `nombre.ilike.%${q}%,marca.ilike.%${q}%,descripcion.ilike.%${q}%,codigo_odoo.ilike.%${q}%,codigo_barras.ilike.%${q}%`
    );
  }
  if (filters.categoria) {
    next = next.eq("categoria", filters.categoria);
  }
  if (filters.estado === "activo") {
    next = next.eq("activo", true);
  } else if (filters.estado === "inactivo") {
    next = next.eq("activo", false);
  }
  return next;
}

function filtrosBase(filters: AdminCatalogProductFilters): AdminCatalogProductFilters {
  return { ...filters, estado: "todos", page: 1 };
}

let costoCache: { at: number; ids: Set<string> } | null = null;
let conteoCache: { key: string; at: number; conteos: AdminCatalogConteos } | null = null;
let categoriasCache: { at: number; items: string[] } | null = null;
const COSTO_TTL_MS = 60_000;
const CONTEO_TTL_MS = 15_000;
const CATEGORIAS_TTL_MS = 5 * 60_000;
const COMERCIAL_MAX = 80;
const RESUMEN_CHUNK = 200;

function olvidarCachesDeLista() {
  costoCache = null;
  conteoCache = null;
  categoriasCache = null;
}

function idsDeCosto(data: unknown): string[] | null {
  const payload = typeof data === "string" ? safeJson(data) : data;
  if (!Array.isArray(payload)) {
    return null;
  }
  return payload.map((id) => text(id)).filter((id): id is string => Boolean(id));
}

function rpcAusente(error: { code?: string; message?: string } | null): boolean {
  if (!error) {
    return false;
  }
  const message = error.message ?? "";
  return error.code === "PGRST202" || /could not find the function|schema cache/i.test(message);
}

async function idsConCosto(): Promise<Set<string>> {
  if (costoCache && Date.now() - costoCache.at < COSTO_TTL_MS) {
    return costoCache.ids;
  }
  const supabase = getSupabaseAdminClient();
  const rpc = await supabase.rpc("productos_con_costo");
  const desdeRpc = idsDeCosto(rpc.data);
  if (!rpc.error && desdeRpc) {
    const ids = new Set(desdeRpc);
    costoCache = { at: Date.now(), ids };
    return ids;
  }
  if (rpc.error && !rpcAusente(rpc.error)) {
    throw rpc.error;
  }
  const ids = new Set<string>();
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from("factura_lineas")
      .select("producto_id, facturas!inner(tipo_documento)")
      .not("producto_id", "is", null)
      .neq("facturas.tipo_documento", "nota_credito")
      .or("costo_unitario.not.is.null,costo_por_presentacion.not.is.null")
      .order("producto_id", { ascending: true })
      .range(from, from + 999);
    if (error) {
      throw error;
    }
    for (const row of data ?? []) {
      const id = text((row as { producto_id?: unknown }).producto_id);
      if (id) {
        ids.add(id);
      }
    }
    if ((data ?? []).length < 1000) {
      break;
    }
  }
  for (let from = 0; from < 20000; from += 1000) {
    const { data, error } = await supabase
      .from("products")
      .select("id")
      .not("costo_manual", "is", null)
      .order("id", { ascending: true })
      .range(from, from + 999);
    if (error) {
      throw error;
    }
    for (const row of data ?? []) {
      const id = text((row as { id?: unknown }).id);
      if (id) {
        ids.add(id);
      }
    }
    if ((data ?? []).length < 1000) {
      break;
    }
  }
  costoCache = { at: Date.now(), ids };
  return ids;
}

async function contar(filters: AdminCatalogProductFilters, ids?: string[]): Promise<number> {
  const supabase = getSupabaseAdminClient();
  let query = applyListFilters(asQuery(supabase.from("products").select("id", { count: "exact", head: true })), filters);
  if (ids) {
    query = query.in("id", ids);
  }
  const { count, error } = await query;
  if (error) {
    throw error;
  }
  return count ?? 0;
}

async function contarConCosto(filters: AdminCatalogProductFilters, conCosto: Set<string>): Promise<number> {
  const ids = Array.from(conCosto);
  if (ids.length === 0) {
    return 0;
  }
  const base = filtrosBase(filters);
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += COSTO_CHUNK) {
    chunks.push(ids.slice(i, i + COSTO_CHUNK));
  }
  let total = 0;
  for (let i = 0; i < chunks.length; i += 8) {
    const group = chunks.slice(i, i + 8);
    const counts = await Promise.all(group.map((chunk) => contar(base, chunk)));
    total += counts.reduce((sum, value) => sum + value, 0);
  }
  return total;
}

function guardarConteos(key: string, conteos: AdminCatalogConteos): AdminCatalogConteos {
  conteoCache = { key, at: Date.now(), conteos };
  return conteos;
}

async function conteosPorRpc(filters: AdminCatalogProductFilters): Promise<AdminCatalogConteos | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.rpc("catalogo_conteos", {
    p_busqueda: sanitizeSearch(filters.q),
    p_categoria: filters.categoria.trim(),
  });
  if (error) {
    if (rpcAusente(error)) {
      return null;
    }
    throw error;
  }
  const row = Array.isArray(data) ? data[0] : data;
  if (!row || typeof row !== "object") {
    return null;
  }
  const record = row as { todos?: unknown; activos?: unknown; inactivos?: unknown; sin_costo?: unknown };
  return {
    todos: num(record.todos) ?? 0,
    activos: num(record.activos) ?? 0,
    inactivos: num(record.inactivos) ?? 0,
    sinCosto: num(record.sin_costo) ?? 0,
  };
}

async function conteosDe(filters: AdminCatalogProductFilters): Promise<AdminCatalogConteos> {
  const key = `${filters.q}\n${filters.categoria}`;
  if (conteoCache && conteoCache.key === key && Date.now() - conteoCache.at < CONTEO_TTL_MS) {
    return conteoCache.conteos;
  }
  const porRpc = await conteosPorRpc(filters);
  if (porRpc) {
    return guardarConteos(key, porRpc);
  }
  const base = filtrosBase(filters);
  const conCosto = await idsConCosto();
  const [todos, activos, inactivos, conCostoEnFiltro] = await Promise.all([
    contar(base),
    contar({ ...base, estado: "activo" }),
    contar({ ...base, estado: "inactivo" }),
    contarConCosto(filters, conCosto),
  ]);
  return guardarConteos(key, {
    todos,
    activos,
    inactivos,
    sinCosto: Math.max(0, todos - conCostoEnFiltro),
  });
}

function ordenarCategorias(items: string[]): string[] {
  return Array.from(new Set(items.map((item) => item.trim()).filter(Boolean))).sort((left, right) => left.localeCompare(right, "es"));
}

async function categoriasDe(): Promise<string[]> {
  if (categoriasCache && Date.now() - categoriasCache.at < CATEGORIAS_TTL_MS) {
    return categoriasCache.items;
  }
  const supabase = getSupabaseAdminClient();
  const rpc = await supabase.rpc("catalogo_categorias");
  let items: string[];
  if (!rpc.error && Array.isArray(rpc.data)) {
    items = ordenarCategorias(rpc.data.map((row) => String((row as { categoria?: unknown }).categoria ?? "")));
  } else if (rpc.error && !rpcAusente(rpc.error)) {
    throw rpc.error;
  } else {
    const { data, error } = await supabase.from("products").select("categoria").order("categoria", { ascending: true });
    if (error) {
      throw error;
    }
    items = ordenarCategorias((data ?? []).map((row) => String(row.categoria ?? "")));
  }
  categoriasCache = { at: Date.now(), items };
  return items;
}

function excluirConCosto(query: FilterQuery, conCosto: Set<string>): FilterQuery {
  if (conCosto.size === 0 || conCosto.size > NOT_IN_MAX) {
    return query;
  }
  return query.not("id", "in", `(${Array.from(conCosto).join(",")})`);
}

async function paginaDirecta(
  filters: AdminCatalogProductFilters,
  conCosto: Set<string>
): Promise<{ rows: AdminCatalogProduct[]; total: number }> {
  const supabase = getSupabaseAdminClient();
  const from = (filters.page - 1) * CATALOG_PRODUCTS_PAGE_SIZE;
  const to = from + CATALOG_PRODUCTS_PAGE_SIZE - 1;
  let query = applyListFilters(
    asQuery(supabase.from("products").select(SELECT_FIELDS, { count: "exact" }).order("nombre", { ascending: true }).range(from, to)),
    filters.estado === "sin_costo" ? { ...filters, estado: "todos" } : filters
  );
  if (filters.estado === "sin_costo") {
    query = excluirConCosto(query, conCosto);
  }
  const { data, error, count } = await query;
  if (error) {
    throw error;
  }
  return {
    rows: (data ?? []).map((row) => mapRow(row as ProductRow)),
    total: count ?? 0,
  };
}

async function idsOrdenados(filters: AdminCatalogProductFilters, max: number, conCosto?: Set<string>): Promise<string[]> {
  const supabase = getSupabaseAdminClient();
  const ids: string[] = [];
  const base = filters.estado === "sin_costo" ? { ...filters, estado: "todos" as const } : filters;
  for (let from = 0; ids.length < max && from < 20000; from += 1000) {
    let query = applyListFilters(
      asQuery(supabase.from("products").select("id").order("nombre", { ascending: true }).range(from, from + 999)),
      base
    );
    if (filters.estado === "sin_costo" && conCosto && conCosto.size > 0 && conCosto.size <= NOT_IN_MAX) {
      query = excluirConCosto(query, conCosto);
    }
    const { data, error } = await query;
    if (error) {
      throw error;
    }
    const batch = (data ?? []).map((row) => String((row as { id: string }).id));
    for (const id of batch) {
      if (filters.estado === "sin_costo" && conCosto && conCosto.size > NOT_IN_MAX && conCosto.has(id)) {
        continue;
      }
      ids.push(id);
      if (ids.length >= max) {
        break;
      }
    }
    if (batch.length < 1000) {
      break;
    }
  }
  return ids;
}

async function filasPorIds(ids: string[]): Promise<AdminCatalogProduct[]> {
  if (ids.length === 0) {
    return [];
  }
  const supabase = getSupabaseAdminClient();
  const products: AdminCatalogProduct[] = [];
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { data, error } = await supabase.from("products").select(SELECT_FIELDS).in("id", chunk);
    if (error) {
      throw error;
    }
    products.push(...(data ?? []).map((row) => mapRow(row as ProductRow)));
  }
  const order = new Map(ids.map((id, index) => [id, index]));
  return products.sort((left, right) => (order.get(left.id) ?? 0) - (order.get(right.id) ?? 0));
}

async function paginaSinCosto(
  filters: AdminCatalogProductFilters,
  conCosto: Set<string>,
  total: number
): Promise<{ rows: AdminCatalogProduct[]; total: number }> {
  if (conCosto.size === 0 || conCosto.size <= NOT_IN_MAX) {
    return paginaDirecta(filters, conCosto);
  }
  const start = (filters.page - 1) * CATALOG_PRODUCTS_PAGE_SIZE;
  const needed = start + CATALOG_PRODUCTS_PAGE_SIZE;
  const ids = await idsOrdenados(filters, needed, conCosto);
  const slice = ids.slice(start, start + CATALOG_PRODUCTS_PAGE_SIZE);
  return { rows: await filasPorIds(slice), total };
}

function fechaClave(emision: unknown, recibido: unknown): string {
  return `${text(emision)?.slice(0, 10) ?? ""} ${text(recibido) ?? ""}`.trim();
}

async function lineasDe(ids: string[]): Promise<LineaCompra[]> {
  if (ids.length === 0) {
    return [];
  }
  const supabase = getSupabaseAdminClient();
  const lineas: LineaCompra[] = [];
  for (let i = 0; i < ids.length; i += 40) {
    const chunk = ids.slice(i, i + 40);
    for (let from = 0; from < 3000; from += 1000) {
      const { data, error } = await supabase
        .from("factura_lineas")
        .select(
          "producto_id, factura_id, costo_unitario, costo_por_presentacion, facturas!inner(fecha_emision, recibido_en, tipo_documento, proveedor_id, proveedores(id, nombre))"
        )
        .in("producto_id", chunk)
        .neq("facturas.tipo_documento", "nota_credito")
        .order("factura_id", { ascending: false })
        .range(from, from + 999);
      if (error) {
        throw error;
      }
      for (const row of data ?? []) {
        const record = row as Record<string, unknown>;
        const productoId = text(record.producto_id);
        const facturaId = text(record.factura_id);
        if (!productoId || !facturaId) {
          continue;
        }
        const factura = uno(record.facturas) as Record<string, unknown> | null;
        const proveedor = uno(factura?.proveedores) as { id?: unknown; nombre?: unknown } | null;
        const unitario = num(record.costo_unitario);
        const recibido = text(factura?.recibido_en);
        const emision = text(factura?.fecha_emision)?.slice(0, 10) ?? "";
        lineas.push({
          productoId,
          facturaId,
          fecha: fechaClave(factura?.fecha_emision, factura?.recibido_en),
          instante: recibido || emision,
          costo: unitario ?? num(record.costo_por_presentacion),
          proveedorId: text(proveedor?.id) ?? text(factura?.proveedor_id),
          proveedorNombre: text(proveedor?.nombre),
        });
      }
      if ((data ?? []).length < 1000) {
        break;
      }
    }
  }
  return lineas;
}

function resumir(ids: string[], lineas: LineaCompra[]): Map<string, ResumenProducto> {
  const porProducto = new Map<string, LineaCompra[]>();
  for (const linea of lineas) {
    const lista = porProducto.get(linea.productoId) ?? [];
    lista.push(linea);
    porProducto.set(linea.productoId, lista);
  }
  const resumen = new Map<string, ResumenProducto>();
  for (const id of ids) {
    const compras = porProducto.get(id) ?? [];
    const proveedores = new Map<string, AdminCatalogProveedor & { clave: string }>();
    let mejor: LineaCompra | null = null;
    for (const linea of compras) {
      if (linea.proveedorId && linea.proveedorNombre) {
        const actual = proveedores.get(linea.proveedorId);
        if (!actual || linea.fecha > actual.clave) {
          proveedores.set(linea.proveedorId, {
            id: linea.proveedorId,
            nombre: linea.proveedorNombre,
            ultimaCompra: linea.fecha.slice(0, 10) || null,
            clave: linea.fecha,
          });
        }
      }
      if (linea.costo != null && (!mejor || linea.fecha >= mejor.fecha)) {
        mejor = linea;
      }
    }
    const costo = mejor?.costo ?? null;
    resumen.set(id, {
      costo,
      costoEn: mejor?.fecha.slice(0, 10) || null,
      costoClave: mejor?.instante || null,
      proveedores: Array.from(proveedores.values())
        .sort((left, right) => right.clave.localeCompare(left.clave))
        .map(({ id: proveedorId, nombre, ultimaCompra }) => ({ id: proveedorId, nombre, ultimaCompra })),
      compra:
        mejor && costo != null
          ? {
              facturaId: mejor.facturaId,
              fecha: mejor.fecha.slice(0, 10) || null,
              proveedor: mejor.proveedorNombre,
              costo,
            }
          : null,
    });
  }
  return resumen;
}

function vacioResumen(ids: string[]): Map<string, ResumenProducto> {
  const resumen = new Map<string, ResumenProducto>();
  for (const id of ids) {
    resumen.set(id, { costo: null, costoEn: null, costoClave: null, proveedores: [], compra: null });
  }
  return resumen;
}

function proveedoresDe(value: unknown): AdminCatalogProveedor[] {
  const parsed = typeof value === "string" ? safeJson(value) : value;
  if (!Array.isArray(parsed)) {
    return [];
  }
  const proveedores: AdminCatalogProveedor[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== "object") {
      continue;
    }
    const row = item as { id?: unknown; nombre?: unknown; ultimaCompra?: unknown };
    const id = text(row.id);
    const nombre = text(row.nombre);
    if (!id || !nombre) {
      continue;
    }
    proveedores.push({ id, nombre, ultimaCompra: text(row.ultimaCompra)?.slice(0, 10) ?? null });
  }
  return proveedores;
}

function safeJson(value: string): unknown {
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}

async function resumenPorRpc(ids: string[]): Promise<Map<string, ResumenProducto> | null> {
  if (ids.length === 0) {
    return new Map();
  }
  const supabase = getSupabaseAdminClient();
  const resumen = vacioResumen(ids);
  for (let i = 0; i < ids.length; i += RESUMEN_CHUNK) {
    const chunk = ids.slice(i, i + RESUMEN_CHUNK);
    const { data, error } = await supabase.rpc("producto_resumen_comercial", { p_ids: chunk });
    if (error) {
      if (rpcAusente(error)) {
        return null;
      }
      throw error;
    }
    for (const row of data ?? []) {
      const record = row as {
        producto_id?: unknown;
        factura_id?: unknown;
        costo?: unknown;
        costo_en?: unknown;
        costo_clave?: unknown;
        proveedor?: unknown;
        proveedores?: unknown;
      };
      const id = text(record.producto_id);
      if (!id || !resumen.has(id)) {
        continue;
      }
      const costo = num(record.costo);
      const facturaId = text(record.factura_id);
      const fecha = text(record.costo_en)?.slice(0, 10) || null;
      resumen.set(id, {
        costo,
        costoEn: fecha,
        costoClave: text(record.costo_clave) || fecha,
        proveedores: proveedoresDe(record.proveedores),
        compra:
          costo != null && facturaId
            ? { facturaId, fecha, proveedor: text(record.proveedor), costo }
            : null,
      });
    }
  }
  return resumen;
}

async function resumenDe(ids: string[]): Promise<Map<string, ResumenProducto>> {
  const unicos = Array.from(new Set(ids));
  const porRpc = await resumenPorRpc(unicos);
  if (porRpc) {
    return porRpc;
  }
  return resumir(unicos, await lineasDe(unicos));
}

async function adjuntarResumen(products: AdminCatalogProduct[]): Promise<{
  products: AdminCatalogProduct[];
  compras: Map<string, AdminCatalogCompra | null>;
}> {
  const resumen = await resumenDe(products.map((product) => product.id));
  const compras = new Map<string, AdminCatalogCompra | null>();
  const next = products.map((product) => {
    const item = resumen.get(product.id);
    compras.set(product.id, item?.compra ?? null);
    return aplicarResumen(product, item);
  });
  return { products: next, compras };
}

function paraLista(product: AdminCatalogProduct): AdminCatalogProduct {
  return { ...product, descripcion: recorteDescripcion(product.descripcion) };
}

export async function listAdminCatalogProductMeta(
  filters: AdminCatalogProductFilters
): Promise<{ categories: string[]; conteos: AdminCatalogConteos }> {
  const [categories, conteos] = await Promise.all([categoriasDe(), conteosDe(filters)]);
  return { categories, conteos };
}

export async function resumenComercialProductos(ids: string[]): Promise<AdminCatalogComercial[]> {
  const unique = Array.from(new Set(ids.map((id) => id.trim()).filter((id) => isUuid(id)))).slice(0, COMERCIAL_MAX);
  const resumen = await resumenDe(unique);
  return unique.map((id) => {
    const item = resumen.get(id);
    return {
      id,
      costo: item?.costo ?? null,
      costoEn: item?.costoEn ?? null,
      proveedores: item?.proveedores ?? [],
    };
  });
}

export async function listAdminCatalogProducts(
  filters: AdminCatalogProductFilters,
  options: { comercial?: boolean; meta?: boolean } = {}
): Promise<AdminCatalogProductList> {
  const comercial = options.comercial !== false;
  const meta = options.meta !== false;
  const [conCosto, categories, conteos] = await Promise.all([
    filters.estado === "sin_costo" ? idsConCosto() : Promise.resolve(null),
    meta ? categoriasDe() : Promise.resolve([] as string[]),
    meta ? conteosDe(filters) : Promise.resolve(null),
  ]);
  const page =
    filters.estado === "sin_costo"
      ? await paginaSinCosto(filters, conCosto ?? new Set<string>(), conteos?.sinCosto ?? (await conteosDe(filters)).sinCosto)
      : await paginaDirecta(filters, conCosto ?? new Set<string>());
  const rows = comercial ? (await adjuntarResumen(page.rows)).products : page.rows;
  return {
    products: rows.map(paraLista),
    total: page.total,
    page: filters.page,
    pageSize: CATALOG_PRODUCTS_PAGE_SIZE,
    categories,
    conteos,
  };
}

export async function listAdminCatalogProductIds(filters: AdminCatalogProductFilters): Promise<string[]> {
  if (filters.estado !== "sin_costo") {
    return idsOrdenados(filters, IDS_MAX);
  }
  const conCosto = await idsConCosto();
  return idsOrdenados(filters, IDS_MAX, conCosto);
}

async function presentacionesDe(productoId: string): Promise<AdminCatalogPresentacion[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("producto_presentaciones")
    .select("presentacion, unidades, proveedores(nombre)")
    .eq("producto_id", productoId);
  if (error) {
    throw error;
  }
  const orden = new Map<string, number>(FACTURA_PRESENTACIONES.map((item, index) => [item.id, index]));
  return (data ?? [])
    .map((row) => {
      const record = row as { presentacion?: unknown; unidades?: unknown; proveedores?: { nombre?: unknown } | Array<{ nombre?: unknown }> | null };
      const presentacion = text(record.presentacion);
      const unidades = num(record.unidades);
      if (!presentacion || unidades == null || unidades <= 0) {
        return null;
      }
      const proveedor = uno(record.proveedores);
      return {
        presentacion,
        etiqueta: labelOf(FACTURA_PRESENTACIONES, presentacion),
        unidades,
        proveedor: text(proveedor?.nombre),
      };
    })
    .filter((item): item is AdminCatalogPresentacion => item != null)
    .sort(
      (left, right) =>
        (orden.get(left.presentacion) ?? 9) - (orden.get(right.presentacion) ?? 9) ||
        (left.proveedor ?? "").localeCompare(right.proveedor ?? "", "es")
    );
}

export async function getAdminCatalogProduct(id: string): Promise<AdminCatalogProductDetalle | null> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("products").select(SELECT_FIELDS).eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    return null;
  }
  const [resumen, presentaciones, categories, ficha, fotosInternas] = await Promise.all([
    adjuntarResumen([mapRow(data as ProductRow)]),
    presentacionesDe(id),
    categoriasDe(),
    fichaParaAdmin(id),
    fotosInternasDe(id),
  ]);
  const product = resumen.products[0];
  if (!product) {
    return null;
  }
  return {
    product,
    compra: resumen.compras.get(id) ?? null,
    presentaciones,
    categories,
    ficha,
    fotosInternas,
  };
}

async function fotosInternasDe(id: string) {
  try {
    const fotos = await listarFotosInternas(id);
    return fotos.map((foto) => ({
      id: foto.id,
      tipo: foto.tipo,
      fecha: foto.fecha,
      origen: foto.origen,
      subidoPor: foto.subidoPor,
      nota: foto.nota,
      conteoId: foto.conteoId,
      facturaId: foto.facturaId,
    }));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function fetchAdminCatalogProductsForExport(
  filters: AdminCatalogProductFilters,
  ids?: string[]
): Promise<AdminCatalogProduct[]> {
  let products: AdminCatalogProduct[] = [];
  if (ids && ids.length > 0) {
    const unique = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean))).slice(0, EXPORT_MAX);
    products = await filasPorIds(unique);
    products.sort((left, right) => left.nombre.localeCompare(right.nombre, "es"));
  } else if (filters.estado === "sin_costo") {
    const conCosto = await idsConCosto();
    const matching = await idsOrdenados(filters, EXPORT_MAX, conCosto);
    products = await filasPorIds(matching);
  } else {
    const supabase = getSupabaseAdminClient();
    for (let from = 0; from < EXPORT_MAX; from += 1000) {
      const { data, error } = await applyListFilters(
        asQuery(supabase.from("products").select(SELECT_FIELDS).order("nombre", { ascending: true }).range(from, from + 999)),
        filters
      );
      if (error) {
        throw error;
      }
      const batch = (data ?? []).map((row) => mapRow(row as ProductRow));
      products.push(...batch);
      if (batch.length < 1000) {
        break;
      }
    }
  }
  const { products: conResumen } = await adjuntarResumen(products);
  return conResumen;
}

export function catalogExportRows(products: AdminCatalogProduct[]): Array<Array<string | number>> {
  return products.map((product) => [
    product.fotoUrl || "",
    product.nombre,
    product.marca || "",
    isUncategorized(product.categoria) ? "Sin categoría" : product.categoria,
    product.precio,
    product.tasaItbis,
    product.costo ?? "",
    etiquetaCostoFuente(product.costoFuente),
    product.margen == null ? "" : Math.round(product.margen * 1000) / 10,
    product.proveedores.map((item) => item.nombre).join(", "),
    product.codigoOdoo || "",
    product.codigoBarras || "",
    product.activo ? "Activo" : "Inactivo",
  ]);
}

export async function updateAdminCatalogProduct(input: {
  id: string;
  nombre?: unknown;
  descripcion?: unknown;
  marca?: unknown;
  categoria?: unknown;
  precio?: unknown;
  costo?: unknown;
  tasaItbis?: unknown;
  activo?: unknown;
}): Promise<AdminCatalogProduct> {
  if (!input.id) {
    throw new Error("Falta el producto");
  }
  const patch: {
    nombre?: string;
    descripcion?: string | null;
    marca?: string | null;
    categoria?: string;
    precio?: number;
    costo_manual?: number | null;
    costo_manual_fuente?: CostoManualFuente | null;
    costo_manual_en?: string | null;
    activo?: boolean;
    tasa_itbis?: number;
  } = {};
  if (input.nombre !== undefined) {
    const nombre = String(input.nombre ?? "").trim();
    if (!nombre) {
      throw new Error("El nombre no puede quedar vacío");
    }
    patch.nombre = nombre;
  }
  if (input.descripcion !== undefined) {
    const descripcion = String(input.descripcion ?? "").trim();
    patch.descripcion = descripcion ? descripcion.slice(0, 4000) : null;
  }
  if (input.marca !== undefined) {
    const marca = input.marca == null ? "" : String(input.marca).trim();
    patch.marca = marca || null;
  }
  if (input.categoria !== undefined) {
    const categoria = String(input.categoria ?? "").trim();
    if (!categoria) {
      throw new Error("La categoría no puede quedar vacía");
    }
    patch.categoria = categoria;
  }
  if (input.precio !== undefined) {
    const parsed = typeof input.precio === "number" ? input.precio : parsePrice(String(input.precio ?? ""));
    if (parsed == null || parsed < 0) {
      throw new Error("Precio inválido");
    }
    patch.precio = Math.round(parsed * 100) / 100;
  }
  if (input.costo !== undefined) {
    if (input.costo == null || input.costo === "") {
      patch.costo_manual = null;
      patch.costo_manual_fuente = null;
      patch.costo_manual_en = null;
    } else {
      const parsed = typeof input.costo === "number" ? input.costo : parsePrice(String(input.costo));
      if (parsed == null || parsed < 0) {
        throw new Error("Costo inválido");
      }
      patch.costo_manual = Math.round(parsed * 10000) / 10000;
      patch.costo_manual_fuente = "admin";
      patch.costo_manual_en = new Date().toISOString();
    }
  }
  if (input.tasaItbis !== undefined) {
    const tasa = typeof input.tasaItbis === "number" ? input.tasaItbis : Number(input.tasaItbis);
    if (tasa !== 0 && tasa !== 16 && tasa !== 18) {
      throw new Error("La tasa de ITBIS tiene que ser 0, 16 o 18");
    }
    patch.tasa_itbis = tasa;
  }
  if (input.activo !== undefined) {
    if (typeof input.activo !== "boolean") {
      throw new Error("Estado inválido");
    }
    patch.activo = input.activo;
  }
  if (Object.keys(patch).length === 0) {
    throw new Error("Nada que actualizar");
  }

  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("products").update(patch).eq("id", input.id).select(SELECT_FIELDS).maybeSingle();
  if (error || !data) {
    throw error ?? new Error("No pudimos guardar el producto");
  }
  olvidarCachesDeLista();
  const mapped = mapRow(data as ProductRow);
  let product = mapped;
  try {
    const resumen = await adjuntarResumen([mapped]);
    product = resumen.products[0] ?? mapped;
  } catch (resumenError) {
    console.error("[admin] catalog product cost", resumenError);
  }
  await publishAgentEvent("producto.actualizado", {
    id: product.id,
    nombre: product.nombre,
    marca: product.marca,
    categoria: product.categoria,
    precio: product.precio,
    codigoOdoo: product.codigoOdoo,
    codigoBarras: product.codigoBarras,
    activo: product.activo,
  });
  return product;
}

export async function batchUpdateAdminCatalogProducts(input: {
  ids: string[];
  activo?: unknown;
  categoria?: unknown;
}): Promise<{ updated: number }> {
  const ids = Array.from(new Set(input.ids.map((id) => id.trim()).filter(Boolean))).slice(0, BATCH_MAX);
  if (ids.length === 0) {
    throw new Error("No hay productos seleccionados");
  }
  const patch: { activo?: boolean; categoria?: string } = {};
  if (input.activo !== undefined) {
    if (typeof input.activo !== "boolean") {
      throw new Error("Estado inválido");
    }
    patch.activo = input.activo;
  }
  if (input.categoria !== undefined) {
    const categoria = String(input.categoria ?? "").trim();
    if (!categoria) {
      throw new Error("La categoría no puede quedar vacía");
    }
    patch.categoria = categoria;
  }
  if (Object.keys(patch).length === 0) {
    throw new Error("Nada que actualizar");
  }

  const supabase = getSupabaseAdminClient();
  let updated = 0;
  for (let i = 0; i < ids.length; i += 100) {
    const chunk = ids.slice(i, i + 100);
    const { error, count } = await supabase.from("products").update(patch, { count: "exact" }).in("id", chunk);
    if (error) {
      throw error;
    }
    updated += count ?? chunk.length;
  }
  olvidarCachesDeLista();
  await publishAgentEvent("productos.actualizados", { updated, ...patch });
  return { updated };
}
