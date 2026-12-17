import { registrarCambiosAgente } from "@/lib/agent-sensible";
import { isUuid } from "@/lib/facturas-shared";
import { esEsquemaPendiente, FichaError } from "@/lib/fichas-shared";
import {
  HECHOS_NEGOCIO_SUJETOS,
  leerAltaHechoNegocio,
  recortarHechoNegocio,
  type HechoNegocio,
  type SujetoHechoNegocio,
} from "@/lib/hechos-negocio-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";

const SELECT = "id, sujeto_tipo, sujeto_id, texto, actor, activo, creado_en, actualizado_en";

function mapHecho(row: Record<string, unknown>): HechoNegocio {
  return {
    id: String(row.id),
    sujetoTipo: String(row.sujeto_tipo) as SujetoHechoNegocio,
    sujetoId: typeof row.sujeto_id === "string" ? row.sujeto_id : null,
    texto: String(row.texto ?? ""),
    actor: String(row.actor ?? ""),
    activo: row.activo !== false,
    creadoEn: String(row.creado_en ?? ""),
    actualizadoEn: String(row.actualizado_en ?? ""),
  };
}

function sanearTextoHecho(value: string | null | undefined): string {
  return (value ?? "").replace(/[%*,()\\]/g, " ").trim().slice(0, 80);
}

export async function listarHechosNegocio(filtro: {
  productoId?: string | null;
  proveedorId?: string | null;
  sujetoTipo?: string | null;
  q?: string | null;
  incluirInactivos?: boolean;
}): Promise<HechoNegocio[]> {
  const sujetoTipo = (filtro.sujetoTipo ?? "").trim();
  if (sujetoTipo && !(HECHOS_NEGOCIO_SUJETOS as readonly string[]).includes(sujetoTipo)) {
    throw new FichaError("sujetoTipo tiene que ser general, producto o proveedor");
  }
  try {
    const supabase = getSupabaseAdminClient();
    let query = supabase.from("hechos_negocio").select(SELECT).order("creado_en", { ascending: false }).limit(80);
    if (!filtro.incluirInactivos) {
      query = query.eq("activo", true);
    }
    if (filtro.productoId) {
      query = query.eq("sujeto_tipo", "producto").eq("sujeto_id", filtro.productoId);
    } else if (filtro.proveedorId) {
      query = query.eq("sujeto_tipo", "proveedor").eq("sujeto_id", filtro.proveedorId);
    } else if (sujetoTipo) {
      query = query.eq("sujeto_tipo", sujetoTipo);
    }
    const q = sanearTextoHecho(filtro.q);
    if (q) {
      query = query.ilike("texto", `%${q}%`);
    }
    const { data, error } = await query;
    if (error) {
      throw error;
    }
    return (data ?? []).map((row) => mapHecho(row as Record<string, unknown>));
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function crearHechoNegocio(body: Record<string, unknown>, actor: string): Promise<HechoNegocio> {
  const alta = leerAltaHechoNegocio(body);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("hechos_negocio")
    .insert({
      sujeto_tipo: alta.sujetoTipo,
      sujeto_id: alta.sujetoId,
      texto: alta.texto,
      actor,
      activo: true,
    })
    .select(SELECT)
    .single();
  if (error) {
    if (esEsquemaPendiente(error)) {
      throw new FichaError("Falta aplicar la migración de hechos de negocio.", 500);
    }
    throw error;
  }
  const hecho = mapHecho(data as Record<string, unknown>);
  await registrarCambiosAgente("hecho_negocio", hecho.id, actor, { id: null }, { id: hecho.id, texto: hecho.texto });
  return hecho;
}

export async function actualizarHechoNegocio(id: string, body: Record<string, unknown>, actor: string): Promise<HechoNegocio> {
  if (!isUuid(id)) {
    throw new FichaError("No encontramos ese hecho", 404);
  }
  const textoRaw = typeof body.texto === "string" ? body.texto.trim() : "";
  if (textoRaw.length < 3) {
    throw new FichaError("El texto tiene que tener al menos 3 caracteres");
  }
  const texto = recortarHechoNegocio(textoRaw);
  const supabase = getSupabaseAdminClient();
  const actual = await supabase.from("hechos_negocio").select(SELECT).eq("id", id).maybeSingle();
  if (actual.error) {
    throw actual.error;
  }
  if (!actual.data) {
    throw new FichaError("No encontramos ese hecho", 404);
  }
  const { data, error } = await supabase
    .from("hechos_negocio")
    .update({ texto, actualizado_en: new Date().toISOString() })
    .eq("id", id)
    .select(SELECT)
    .single();
  if (error) {
    throw error;
  }
  const hecho = mapHecho(data as Record<string, unknown>);
  await registrarCambiosAgente("hecho_negocio", id, actor, { texto: actual.data.texto }, { texto: hecho.texto });
  return hecho;
}

export async function darDeBajaHechoNegocio(id: string, actor: string): Promise<HechoNegocio> {
  if (!isUuid(id)) {
    throw new FichaError("No encontramos ese hecho", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("hechos_negocio")
    .update({ activo: false, actualizado_en: new Date().toISOString() })
    .eq("id", id)
    .select(SELECT)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese hecho", 404);
  }
  const hecho = mapHecho(data as Record<string, unknown>);
  await registrarCambiosAgente("hecho_negocio", id, actor, { activo: true }, { activo: false });
  return hecho;
}
