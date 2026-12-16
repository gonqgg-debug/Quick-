import { esEsquemaPendiente, FichaError } from "@/lib/fichas-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const APROBADO_GONZALO = "gonzalo";

export type AprobacionSensible = {
  aprobadoPor: string;
  motivo: string;
};

export type CambioAgente = {
  id: string;
  entidad: string;
  entidadId: string;
  actor: string;
  aprobadoPor: string | null;
  motivo: string | null;
  campo: string;
  antes: unknown;
  despues: unknown;
  revertidoEn: string | null;
  revertidoPor: string | null;
  creadoEn: string;
};

export function exigirAprobacionSensible(body: Record<string, unknown>): AprobacionSensible {
  const aprobadoPor = typeof body.aprobadoPor === "string" ? body.aprobadoPor.trim().toLowerCase() : "";
  const motivo = typeof body.motivo === "string" ? body.motivo.trim() : "";
  if (aprobadoPor !== APROBADO_GONZALO || motivo.length < 3) {
    throw new FichaError(
      'Esta escritura es sensible: manda aprobadoPor: "gonzalo" y un motivo de al menos 3 caracteres',
      403
    );
  }
  return { aprobadoPor: APROBADO_GONZALO, motivo };
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function mapCambio(row: Record<string, unknown>): CambioAgente {
  return {
    id: String(row.id),
    entidad: String(row.entidad),
    entidadId: String(row.entidad_id),
    actor: String(row.actor),
    aprobadoPor: text(row.aprobado_por),
    motivo: text(row.motivo),
    campo: String(row.campo),
    antes: row.antes ?? null,
    despues: row.despues ?? null,
    revertidoEn: text(row.revertido_en),
    revertidoPor: text(row.revertido_por),
    creadoEn: String(row.creado_en ?? ""),
  };
}

export async function registrarCambioAgente(input: {
  entidad: string;
  entidadId: string;
  actor: string;
  aprobadoPor?: string | null;
  motivo?: string | null;
  campo: string;
  antes: unknown;
  despues: unknown;
}): Promise<CambioAgente | null> {
  const mismo = JSON.stringify(input.antes ?? null) === JSON.stringify(input.despues ?? null);
  if (mismo) {
    return null;
  }
  try {
    const supabase = getSupabaseAdminClient();
    const { data, error } = await supabase
      .from("agent_cambios")
      .insert({
        entidad: input.entidad,
        entidad_id: input.entidadId,
        actor: input.actor,
        aprobado_por: input.aprobadoPor ?? null,
        motivo: input.motivo ?? null,
        campo: input.campo,
        antes: input.antes ?? null,
        despues: input.despues ?? null,
      })
      .select("id, entidad, entidad_id, actor, aprobado_por, motivo, campo, antes, despues, revertido_en, revertido_por, creado_en")
      .single();
    if (error) {
      throw error;
    }
    return data ? mapCambio(data as Record<string, unknown>) : null;
  } catch (error) {
    if (esEsquemaPendiente(error)) {
      return null;
    }
    throw error;
  }
}

export async function registrarCambiosAgente(
  entidad: string,
  entidadId: string,
  actor: string,
  antes: Record<string, unknown>,
  despues: Record<string, unknown>,
  aprobacion?: AprobacionSensible | null
): Promise<CambioAgente[]> {
  const campos = Object.keys({ ...antes, ...despues });
  const guardados: CambioAgente[] = [];
  for (const campo of campos) {
    const cambio = await registrarCambioAgente({
      entidad,
      entidadId,
      actor,
      aprobadoPor: aprobacion?.aprobadoPor,
      motivo: aprobacion?.motivo,
      campo,
      antes: antes[campo] ?? null,
      despues: despues[campo] ?? null,
    });
    if (cambio) {
      guardados.push(cambio);
    }
  }
  return guardados;
}

export async function leerCambioAgente(id: string): Promise<CambioAgente> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("agent_cambios")
    .select("id, entidad, entidad_id, actor, aprobado_por, motivo, campo, antes, despues, revertido_en, revertido_por, creado_en")
    .eq("id", id)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese cambio", 404);
  }
  return mapCambio(data as Record<string, unknown>);
}

export async function marcarRevertido(id: string, actor: string): Promise<CambioAgente> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("agent_cambios")
    .update({ revertido_en: new Date().toISOString(), revertido_por: actor })
    .eq("id", id)
    .select("id, entidad, entidad_id, actor, aprobado_por, motivo, campo, antes, despues, revertido_en, revertido_por, creado_en")
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new FichaError("No encontramos ese cambio", 404);
  }
  return mapCambio(data as Record<string, unknown>);
}
