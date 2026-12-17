import { randomUUID } from "node:crypto";
import { sniffCaptura, type CapturaMime } from "@/lib/compra-fiscal";
import { FichaError } from "@/lib/fichas-shared";
import { getSupabaseAdminClient } from "@/lib/supabase";

export const PROVEEDOR_ARCHIVOS_BUCKET = "proveedor-archivos";
export const PROVEEDOR_ARCHIVO_MAX_BYTES = 8 * 1024 * 1024;

export type ProveedorArchivoMime =
  | CapturaMime
  | "audio/mpeg"
  | "audio/wav"
  | "audio/ogg"
  | "audio/mp4"
  | "audio/webm";

export type TipoArchivoProveedor = "pdf" | "imagen" | "audio";

const MIME_EXTENSION: Record<ProveedorArchivoMime, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
  "audio/mpeg": "mp3",
  "audio/wav": "wav",
  "audio/ogg": "ogg",
  "audio/mp4": "m4a",
  "audio/webm": "webm",
};

let bucketReady: Promise<void> | null = null;

function ascii(bytes: Uint8Array, start: number, length: number): string {
  return Buffer.from(bytes.subarray(start, start + length)).toString("ascii");
}

export function sniffProveedorArchivo(bytes: Uint8Array): ProveedorArchivoMime | null {
  const captura = sniffCaptura(bytes);
  if (captura) {
    return captura;
  }
  if (bytes.length >= 3 && bytes[0] === 0x49 && bytes[1] === 0x44 && bytes[2] === 0x33) {
    return "audio/mpeg";
  }
  if (bytes.length >= 2 && bytes[0] === 0xff && (bytes[1] & 0xe0) === 0xe0) {
    return "audio/mpeg";
  }
  if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WAVE") {
    return "audio/wav";
  }
  if (bytes.length >= 4 && ascii(bytes, 0, 4) === "OggS") {
    return "audio/ogg";
  }
  if (bytes.length >= 12 && ascii(bytes, 4, 4) === "ftyp") {
    return "audio/mp4";
  }
  if (bytes.length >= 4 && bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) {
    return "audio/webm";
  }
  return null;
}

export function tipoDeMime(mime: ProveedorArchivoMime): TipoArchivoProveedor {
  if (mime === "application/pdf") {
    return "pdf";
  }
  if (mime.startsWith("audio/")) {
    return "audio";
  }
  return "imagen";
}

export function extensionForProveedorArchivo(mime: ProveedorArchivoMime): string {
  return MIME_EXTENSION[mime];
}

export function mimeForProveedorArchivoPath(path: string): ProveedorArchivoMime | null {
  const ext = path.split(".").pop()?.toLowerCase() ?? "";
  if (ext === "jpg" || ext === "jpeg") return "image/jpeg";
  if (ext === "png") return "image/png";
  if (ext === "webp") return "image/webp";
  if (ext === "pdf") return "application/pdf";
  if (ext === "mp3") return "audio/mpeg";
  if (ext === "wav") return "audio/wav";
  if (ext === "ogg") return "audio/ogg";
  if (ext === "m4a") return "audio/mp4";
  if (ext === "webm") return "audio/webm";
  return null;
}

export function parseProveedorArchivoBytes(bytes: Uint8Array): { mime: ProveedorArchivoMime } {
  if (bytes.length > PROVEEDOR_ARCHIVO_MAX_BYTES) {
    throw new FichaError("El archivo no puede pasar de 8 MB");
  }
  const mime = sniffProveedorArchivo(bytes);
  if (!mime) {
    throw new FichaError("El archivo tiene que ser PDF, imagen (JPG, PNG, WebP) o audio (MP3, WAV, OGG, M4A, WebM)");
  }
  return { mime };
}

async function ensureBucket(): Promise<void> {
  if (!bucketReady) {
    bucketReady = (async () => {
      const supabase = getSupabaseAdminClient();
      const { data } = await supabase.storage.listBuckets();
      if (data?.some((bucket) => bucket.id === PROVEEDOR_ARCHIVOS_BUCKET)) {
        return;
      }
      const { error } = await supabase.storage.createBucket(PROVEEDOR_ARCHIVOS_BUCKET, {
        public: false,
        fileSizeLimit: PROVEEDOR_ARCHIVO_MAX_BYTES,
      });
      if (error && !/already exists/i.test(error.message)) {
        console.error("[proveedor-archivos] no se pudo crear el bucket", error);
        throw new FichaError("No pudimos guardar el archivo del proveedor", 500);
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

export async function storeProveedorArchivo(proveedorId: string, bytes: Uint8Array, mime: ProveedorArchivoMime): Promise<string> {
  await ensureBucket();
  const path = `${proveedorId}/${randomUUID()}.${extensionForProveedorArchivo(mime)}`;
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage.from(PROVEEDOR_ARCHIVOS_BUCKET).upload(path, bytes, {
    contentType: mime,
    upsert: false,
  });
  if (error) {
    console.error("[proveedor-archivos] no se pudo subir", error);
    throw new FichaError("No pudimos guardar el archivo del proveedor", 500);
  }
  return path;
}

export async function downloadProveedorArchivo(path: string): Promise<{ bytes: Uint8Array; mime: ProveedorArchivoMime } | null> {
  const mime = mimeForProveedorArchivoPath(path);
  if (!path || !mime) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.storage.from(PROVEEDOR_ARCHIVOS_BUCKET).download(path);
  if (error || !data) {
    console.error("[proveedor-archivos] no se pudo leer", error);
    return null;
  }
  return { bytes: new Uint8Array(await data.arrayBuffer()), mime };
}

export async function removeProveedorArchivo(path: string | null | undefined): Promise<void> {
  if (!path) {
    return;
  }
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.storage.from(PROVEEDOR_ARCHIVOS_BUCKET).remove([path]);
  if (error) {
    console.error("[proveedor-archivos] no se pudo borrar", error);
  }
}
