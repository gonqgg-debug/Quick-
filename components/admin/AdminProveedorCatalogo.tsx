"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AdminInput, adminLabelClass } from "@/components/admin/AdminField";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableRow,
  DataTableTh,
} from "@/components/admin/DataTable";
import type { ItemCatalogoExterno } from "@/lib/catalogo-externo-shared";
import type { Proveedor } from "@/lib/admin-compras-shared";
import { brand } from "@/lib/theme";

type Tab = "catalogo" | "archivos";

type Archivo = {
  id: string;
  filename: string;
  mime: string;
  tipo: string;
  nota: string | null;
  actor: string;
  creadoEn: string;
  url: string;
};

function money(value: number | null): string {
  if (value == null) {
    return "—";
  }
  return `RD$ ${value.toFixed(2)}`;
}

export function AdminProveedorCatalogo({ proveedorId }: { proveedorId: string }) {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("catalogo");
  const [proveedor, setProveedor] = useState<Proveedor | null>(null);
  const [items, setItems] = useState<ItemCatalogoExterno[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [archivos, setArchivos] = useState<Archivo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [nota, setNota] = useState("");
  const [uploading, setUploading] = useState(false);
  const fileRef = useRef<HTMLInputElement | null>(null);

  const loadProveedor = useCallback(async () => {
    const response = await fetch(`/api/admin/proveedores/${proveedorId}`, { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as { proveedor?: Proveedor; error?: string } | null;
    if (!response.ok || !body?.proveedor) {
      throw new Error(body?.error || "No pudimos cargar el proveedor");
    }
    setProveedor(body.proveedor);
  }, [proveedorId, router]);

  const loadCatalogo = useCallback(
    async (query: string, cursor: string | null, append: boolean) => {
      const params = new URLSearchParams();
      if (query.trim()) {
        params.set("q", query.trim());
      }
      if (cursor) {
        params.set("cursor", cursor);
      }
      const response = await fetch(`/api/admin/proveedores/${proveedorId}/catalogo-externo?${params}`, {
        credentials: "include",
      });
      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }
      const body = (await response.json().catch(() => null)) as {
        items?: ItemCatalogoExterno[];
        nextCursor?: string | null;
        error?: string;
      } | null;
      if (!response.ok) {
        throw new Error(body?.error || "No pudimos cargar el catálogo");
      }
      setItems((current) => (append ? [...current, ...(body?.items ?? [])] : body?.items ?? []));
      setNextCursor(body?.nextCursor ?? null);
    },
    [proveedorId, router]
  );

  const loadArchivos = useCallback(async () => {
    const response = await fetch(`/api/admin/proveedores/${proveedorId}/archivos`, { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as { archivos?: Archivo[]; error?: string } | null;
    if (!response.ok) {
      throw new Error(body?.error || "No pudimos cargar los archivos");
    }
    setArchivos(body?.archivos ?? []);
  }, [proveedorId, router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await loadProveedor();
        await Promise.all([loadCatalogo("", null, false), loadArchivos()]);
        if (!cancelled) {
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Error al cargar");
        }
      } finally {
        if (!cancelled) {
          setLoading(false);
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [loadArchivos, loadCatalogo, loadProveedor]);

  async function search() {
    setLoading(true);
    try {
      await loadCatalogo(q, null, false);
      setError(null);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "No pudimos buscar");
    } finally {
      setLoading(false);
    }
  }

  async function upload() {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      setError("Elige un PDF, imagen o audio");
      return;
    }
    setUploading(true);
    try {
      const form = new FormData();
      form.set("archivo", file);
      if (nota.trim()) {
        form.set("nota", nota.trim());
      }
      const response = await fetch(`/api/admin/proveedores/${proveedorId}/archivos`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const body = (await response.json().catch(() => null)) as { archivo?: Archivo; error?: string } | null;
      if (!response.ok || !body?.archivo) {
        throw new Error(body?.error || "No pudimos subir el archivo");
      }
      setArchivos((current) => [body.archivo as Archivo, ...current]);
      setNota("");
      if (fileRef.current) {
        fileRef.current.value = "";
      }
      setError(null);
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "No pudimos subir");
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">Proveedores</p>
      <div className="mt-1 flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">{proveedor?.nombre ?? "Catálogo del proveedor"}</h1>
          <p className="mt-1 text-sm text-brand-muted">
            Este catálogo es el del proveedor, no el de la tienda. La carga masiva la hacen Rodrigo o Phillip por la API.
          </p>
        </div>
        <Link href="/admin/proveedores" className="text-sm font-bold" style={{ color: brand.green }}>
          Volver
        </Link>
      </div>

      <div className="mt-5 flex gap-2">
        {(["catalogo", "archivos"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className="rounded-full px-4 text-sm font-bold"
            style={{
              minHeight: 40,
              backgroundColor: tab === item ? brand.green : "#F3F4F6",
              color: tab === item ? "#fff" : brand.ink,
            }}
          >
            {item === "catalogo" ? "Catálogo del proveedor" : "Archivos"}
          </button>
        ))}
      </div>

      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}

      {tab === "catalogo" ? (
        <div className="mt-5">
          <form
            className="flex flex-wrap gap-2"
            onSubmit={(event) => {
              event.preventDefault();
              void search();
            }}
          >
            <AdminInput
              value={q}
              onChange={(event) => setQ(event.target.value)}
              placeholder="Buscar código, nombre o presentación"
              className="min-w-[240px] flex-1"
            />
            <button
              type="submit"
              className="rounded-full px-4 text-sm font-bold text-white"
              style={{ minHeight: 44, backgroundColor: brand.green }}
            >
              Buscar
            </button>
          </form>

          {loading && items.length === 0 ? (
            <div className="mt-6 h-48 animate-pulse rounded-lg bg-gray-100" />
          ) : items.length === 0 ? (
            <div className="mt-6 rounded-lg px-5 py-14 text-center" style={{ backgroundColor: "#F8FAF7" }}>
              <p className="font-display text-xl font-bold">Todavía no hay ítems</p>
              <p className="mt-2 text-sm text-brand-muted">Rodrigo o Phillip los cargan por POST /api/agent/proveedores/{"{id}"}/catalogo-externo.</p>
            </div>
          ) : (
            <>
              <DataTable className="mt-6" tableClassName="min-w-[860px]">
                <DataTableHead>
                  <DataTableTh>Código</DataTableTh>
                  <DataTableTh>Nombre</DataTableTh>
                  <DataTableTh>Presentación</DataTableTh>
                  <DataTableTh numeric>Precio lista</DataTableTh>
                  <DataTableTh>Unidad</DataTableTh>
                  <DataTableTh>Fuente</DataTableTh>
                </DataTableHead>
                <tbody>
                  {items.map((item) => (
                    <DataTableRow key={item.id}>
                      <DataTableCell className="whitespace-nowrap tabular-nums">{item.codigoProveedor ?? "—"}</DataTableCell>
                      <DataTableCell className="font-semibold">{item.nombre}</DataTableCell>
                      <DataTableCell>{item.presentacion ?? "—"}</DataTableCell>
                      <DataTableCell numeric>{money(item.precioLista)}</DataTableCell>
                      <DataTableCell>{item.unidad ?? "—"}</DataTableCell>
                      <DataTableCell className="max-w-[180px] truncate text-brand-muted" title={item.archivoFuente ?? undefined}>
                        {item.archivoFuente ?? "—"}
                      </DataTableCell>
                    </DataTableRow>
                  ))}
                </tbody>
              </DataTable>
              {nextCursor ? (
                <button
                  type="button"
                  className="mt-4 text-sm font-bold"
                  style={{ color: brand.green }}
                  onClick={() => void loadCatalogo(q, nextCursor, true)}
                >
                  Cargar más
                </button>
              ) : null}
            </>
          )}
        </div>
      ) : (
        <div className="mt-5">
          <div className="rounded-2xl p-4" style={{ backgroundColor: "#F8FAF7" }}>
            <p className="text-sm font-semibold">Subir PDF, imagen o audio</p>
            <label className={`${adminLabelClass} mt-3`}>
              Archivo
              <input ref={fileRef} type="file" accept="application/pdf,image/*,audio/*" className="mt-1 block w-full text-sm" />
            </label>
            <label className={`${adminLabelClass} mt-3`}>
              Nota
              <AdminInput value={nota} onChange={(event) => setNota(event.target.value)} placeholder="Lista 2026, audio del vendedor…" />
            </label>
            <button
              type="button"
              disabled={uploading}
              onClick={() => void upload()}
              className="mt-4 rounded-full px-4 text-sm font-bold text-white disabled:opacity-40"
              style={{ minHeight: 44, backgroundColor: brand.green }}
            >
              {uploading ? "Subiendo..." : "Subir"}
            </button>
          </div>

          {archivos.length === 0 ? (
            <p className="mt-6 text-sm text-brand-muted">Todavía no hay archivos de este proveedor.</p>
          ) : (
            <ul className="mt-6 space-y-2">
              {archivos.map((archivo) => (
                <li key={archivo.id} className="flex flex-wrap items-center justify-between gap-2 rounded-2xl px-4 py-3" style={{ backgroundColor: "#F8FAF7" }}>
                  <div>
                    <p className="font-semibold">{archivo.filename}</p>
                    <p className="text-xs text-brand-muted">
                      {archivo.tipo} · {archivo.nota || "sin nota"}
                    </p>
                  </div>
                  <a href={archivo.url} className="text-sm font-bold" style={{ color: brand.green }}>
                    Abrir
                  </a>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
