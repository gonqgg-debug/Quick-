import { esEsquemaPendiente } from "@/lib/fichas-shared";
import { HECHOS_LIMITE, type SujetoHecho, type TipoHecho } from "@/lib/hechos-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";

export type HechoEntrada = {
  sujetoTipo: SujetoHecho;
  sujetoId: string;
  tipo: TipoHecho;
  texto: string;
  proveedorId?: string | null;
  fuenteTabla: string;
  fuenteId?: string | null;
  actor: string;
  ocurridoEn?: string | null;
  idempotencia: string;
};

export type Hecho = {
  id: string;
  sujetoTipo: SujetoHecho;
  sujetoId: string;
  tipo: TipoHecho;
  texto: string;
  proveedorId: string | null;
  fuenteTabla: string;
  fuenteId: string | null;
  actor: string;
  ocurridoEn: string;
  idempotencia: string;
};

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function mapHecho(row: Record<string, unknown>): Hecho {
  return {
    id: String(row.id),
    sujetoTipo: String(row.sujeto_tipo) as SujetoHecho,
    sujetoId: String(row.sujeto_id),
    tipo: String(row.tipo) as TipoHecho,
    texto: String(row.texto ?? ""),
    proveedorId: text(row.proveedor_id),
    fuenteTabla: String(row.fuente_tabla ?? ""),
    fuenteId: text(row.fuente_id),
    actor: String(row.actor ?? ""),
    ocurridoEn: String(row.ocurrido_en ?? ""),
    idempotencia: String(row.idempotencia ?? ""),
  };
}

function ignorable(error: unknown): boolean {
  if (esEsquemaPendiente(error)) {
    return true;
  }
  const code = typeof error === "object" && error && "code" in error ? String((error as { code: unknown }).code) : "";
  return code === "23505";
}

/** Guarda un hecho. Si la clave ya existe o falta la tabla, no cambia nada más. */
export async function registrarHecho(entrada: HechoEntrada): Promise<void> {
  const actor = entrada.actor.trim();
  const texto = entrada.texto.trim();
  const idempotencia = entrada.idempotencia.trim();
  if (!actor || !texto || idempotencia.length < 3) {
    return;
  }
  try {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.from("hechos").upsert(
      {
        sujeto_tipo: entrada.sujetoTipo,
        sujeto_id: entrada.sujetoId,
        tipo: entrada.tipo,
        texto,
        proveedor_id: entrada.proveedorId ?? null,
        fuente_tabla: entrada.fuenteTabla,
        fuente_id: entrada.fuenteId ?? null,
        actor,
        ocurrido_en: entrada.ocurridoEn ?? new Date().toISOString(),
        idempotencia,
      },
      { onConflict: "idempotencia", ignoreDuplicates: true }
    );
    if (error && !ignorable(error)) {
      console.error("[hechos] no se guardó", entrada.tipo, error);
    }
  } catch (error) {
    if (!ignorable(error)) {
      console.error("[hechos] no se guardó", entrada.tipo, error);
    }
  }
}

export async function listarHechos(filtro: { productoId?: string; proveedorId?: string; soloSujetoProveedor?: boolean; limite?: number }): Promise<Hecho[]> {
  const limite = filtro.limite ?? HECHOS_LIMITE;
  try {
    const supabase = getSupabaseAdminClient();
    const porId = new Map<string, Hecho>();
    if (filtro.productoId) {
      const { data, error } = await supabase
        .from("hechos")
        .select("id, sujeto_tipo, sujeto_id, tipo, texto, proveedor_id, fuente_tabla, fuente_id, actor, ocurrido_en, idempotencia")
        .eq("sujeto_tipo", "producto")
        .eq("sujeto_id", filtro.productoId)
        .order("ocurrido_en", { ascending: false })
        .limit(limite);
      if (error) {
        throw error;
      }
      for (const row of data ?? []) {
        const hecho = mapHecho(row as Record<string, unknown>);
        porId.set(hecho.id, hecho);
      }
    } else if (filtro.proveedorId && filtro.soloSujetoProveedor) {
      const { data, error } = await supabase
        .from("hechos")
        .select("id, sujeto_tipo, sujeto_id, tipo, texto, proveedor_id, fuente_tabla, fuente_id, actor, ocurrido_en, idempotencia")
        .eq("sujeto_tipo", "proveedor")
        .eq("sujeto_id", filtro.proveedorId)
        .order("ocurrido_en", { ascending: false })
        .limit(limite);
      if (error) {
        throw error;
      }
      for (const row of data ?? []) {
        const hecho = mapHecho(row as Record<string, unknown>);
        porId.set(hecho.id, hecho);
      }
    } else if (filtro.proveedorId) {
      const { data, error } = await supabase
        .from("hechos")
        .select("id, sujeto_tipo, sujeto_id, tipo, texto, proveedor_id, fuente_tabla, fuente_id, actor, ocurrido_en, idempotencia")
        .or(`and(sujeto_tipo.eq.proveedor,sujeto_id.eq.${filtro.proveedorId}),proveedor_id.eq.${filtro.proveedorId}`)
        .order("ocurrido_en", { ascending: false })
        .limit(limite);
      if (error) {
        throw error;
      }
      for (const row of data ?? []) {
        const hecho = mapHecho(row as Record<string, unknown>);
        porId.set(hecho.id, hecho);
      }
    }
    return Array.from(porId.values())
      .sort((a, b) => (a.ocurridoEn < b.ocurridoEn ? 1 : a.ocurridoEn > b.ocurridoEn ? -1 : 0))
      .slice(0, limite);
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return [];
    }
    throw error;
  }
}

export async function reasignarHechosProducto(desde: string, hacia: string): Promise<void> {
  if (desde === hacia) {
    return;
  }
  try {
    const supabase = getSupabaseAdminClient();
    const { error } = await supabase.from("hechos").update({ sujeto_id: hacia }).eq("sujeto_tipo", "producto").eq("sujeto_id", desde);
    if (error && !ignorable(error)) {
      throw error;
    }
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return;
    }
    throw error;
  }
}
