import { randomUUID } from "node:crypto";
import {
  CAPTURA_MAX_BYTES,
  extensionForCaptura,
  mimeForCapturaPath,
  parseCapturaBytes,
  type CapturaMime,
} from "@/lib/compra-fiscal";
import { RrhhError } from "@/lib/rrhh-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const RRHH_LEGAL_BUCKET = "rrhh-legal";

let bucketReady: Promise<void> | null = null;

async function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const supabase = getSupabaseAdminClient();
      const { data } = await supabase.storage.listBuckets();
      if (data?.some((bucket) => bucket.id === RRHH_LEGAL_BUCKET)) {
        return;
      }
      const { error } = await supabase.storage.createBucket(RRHH_LEGAL_BUCKET, {
        public: false,
        fileSizeLimit: CAPTURA_MAX_BYTES,
      });
      if (error && !/already exists/i.test(error.message)) {
        console.error("[rrhh-legal] no se pudo crear el bucket", error);
        throw new RrhhError("No pudimos guardar el archivo", 500);
      }
    })();
  }
  try {
    await bucketReady;
  } catch (error) {
    bucketReady = null;
    throw error;
  }
}

export function parseArchivoBytes(bytes: Uint8Array): { mime: CapturaMime } {
  const parsed = parseCapturaBytes(bytes);
  if (!parsed.ok) {
    throw new RrhhError(parsed.message.replace(/captura/gi, "archivo"));
  }
  return { mime: parsed.mime };
}

export async function storeRrhhLegalArchivo(folder: string, bytes: Uint8Array, mime: CapturaMime): Promise<string> {
  await ensureBucket();
  const safeFolder = folder.replace(/[^a-zA-Z0-9/_-]/g, "").replace(/^\/+|\/+$/g, "") || "archivos";
  const path = `${safeFolder}/${randomUUID()}.${extensionForCaptura(mime)}`;
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage.from(RRHH_LEGAL_BUCKET).upload(path, bytes, {
    contentType: mime,
    upsert: false,
  });
  if (error) {
    console.error("[rrhh-legal] no se pudo subir", error);
    throw new RrhhError("No pudimos guardar el archivo", 500);
  }
  return path;
}

export async function downloadRrhhLegalArchivo(path: string): Promise<{ bytes: Uint8Array; mime: CapturaMime } | null> {
  if (!path) {
    return null;
  }
  const mime = mimeForCapturaPath(path);
  if (!mime) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.storage.from(RRHH_LEGAL_BUCKET).download(path);
  if (error || !data) {
    console.error("[rrhh-legal] no se pudo leer", error);
    return null;
  }
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime };
}

export async function removeRrhhLegalArchivo(path: string | null | undefined): Promise<void> {
  if (!path) {
    return;
  }
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage.from(RRHH_LEGAL_BUCKET).remove([path]);
  if (error) {
    console.error("[rrhh-legal] no se pudo borrar", error);
  }
}

export async function readUploadFromRequest(request: Request, field = "archivo"): Promise<{ bytes: Uint8Array; mime: CapturaMime; filename: string } | null> {
  const contentType = request.headers.get("content-type") ?? "";
  if (!contentType.includes("multipart/form-data")) {
    return null;
  }
  const form = await request.formData();
  const file = form.get(field);
  if (!(file instanceof File) || file.size === 0) {
    return null;
  }
  if (file.size > CAPTURA_MAX_BYTES) {
    throw new RrhhError("El archivo no puede pasar de 4 MB");
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  const { mime } = parseArchivoBytes(bytes);
  const filename = (file.name || `archivo.${extensionForCaptura(mime)}`).slice(0, 180);
  return { bytes, mime, filename };
}

export function formText(form: FormData, key: string): string | null {
  const value = form.get(key);
  return typeof value === "string" ? value : null;
}

export async function readJsonOrMultipart(request: Request): Promise<{
  body: Record<string, unknown>;
  archivo: { bytes: Uint8Array; mime: CapturaMime; filename: string } | null;
}> {
  const contentType = request.headers.get("content-type") ?? "";
  if (contentType.includes("multipart/form-data")) {
    const form = await request.formData();
    const body: Record<string, unknown> = {};
    form.forEach((value, key) => {
      if (key === "archivo" || typeof value !== "string") {
        return;
      }
      body[key] = value;
    });
    const file = form.get("archivo");
    if (file instanceof File && file.size > 0) {
      if (file.size > CAPTURA_MAX_BYTES) {
        throw new RrhhError("El archivo no puede pasar de 4 MB");
      }
      const bytes = new Uint8Array(await file.arrayBuffer());
      const { mime } = parseArchivoBytes(bytes);
      return {
        body,
        archivo: { bytes, mime, filename: (file.name || `archivo.${extensionForCaptura(mime)}`).slice(0, 180) },
      };
    }
    return { body, archivo: null };
  }
  const json = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  return { body: json && typeof json === "object" ? json : {}, archivo: null };
}
