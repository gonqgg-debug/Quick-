"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AdminInput, AdminSelect, AdminTextarea, adminLabelClass } from "@/components/admin/AdminField";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableRow,
  DataTableTh,
} from "@/components/admin/DataTable";
import {
  ALERTAS_VENCIMIENTO,
  LEGAL_CATEGORIAS,
  LEGAL_DOC_ESTADOS,
  PRESTAMO_ESTADOS,
  PRESTAMO_FRECUENCIAS,
  PRESTAMO_MONEDAS,
  type LegalDocumento,
  type Prestamo,
  type PrestamosResumen,
} from "@/lib/legal-shared";
import { formatDayKey, todayDayKey } from "@/lib/local-day";
import { formatPrice } from "@/lib/money";
import { brand } from "@/lib/theme";

type Tab = "documentos" | "prestamos";

const VENCIMIENTO_COLOR: Record<LegalDocumento["vencimiento"]["nivel"], { bg: string; fg: string }> = {
  ok: { bg: "#DCFCE7", fg: "#166534" },
  "60": { bg: "#DBEAFE", fg: "#1E3A8A" },
  "30": { bg: "#FEF3C7", fg: "#92400E" },
  "15": { bg: "#FFEDD5", fg: "#9A3412" },
  vencido: { bg: "#FEE2E2", fg: "#991B1B" },
};

export function AdminLegal() {
  const [tab, setTab] = useState<Tab>("documentos");
  return (
    <div className="mx-auto max-w-6xl">
      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">Equipo</p>
      <h1 className="font-display mt-1 text-2xl font-bold">Documentos legales y préstamos</h1>
      <p className="mt-1 text-sm text-brand-muted">Bóveda de contratos del negocio. Lo laboral se enlaza desde RRHH, sin duplicar archivos.</p>
      <div className="mt-5 flex gap-2">
        {(["documentos", "prestamos"] as const).map((item) => (
          <button
            key={item}
            type="button"
            onClick={() => setTab(item)}
            className="rounded-full px-4 text-sm font-bold"
            style={{
              minHeight: 40,
              backgroundColor: tab === item ? brand.green : "#F3F4F6",
              color: tab === item ? "white" : brand.ink,
            }}
          >
            {item === "documentos" ? "Documentos y contratos" : "Préstamos vigentes"}
          </button>
        ))}
      </div>
      {tab === "documentos" ? <DocumentosTab /> : <PrestamosTab />}
    </div>
  );
}

function DocumentosTab() {
  const router = useRouter();
  const [documentos, setDocumentos] = useState<LegalDocumento[]>([]);
  const [categoria, setCategoria] = useState("");
  const [alerta, setAlerta] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    const params = new URLSearchParams();
    if (categoria) {
      params.set("categoria", categoria);
    }
    if (alerta) {
      params.set("alerta", alerta);
    }
    const response = await fetch(`/api/admin/legal/documentos${params.toString() ? `?${params}` : ""}`, { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as { documentos?: LegalDocumento[]; error?: string } | null;
    if (!response.ok) {
      throw new Error(body?.error || "No pudimos cargar");
    }
    setDocumentos(body?.documentos ?? []);
  }, [alerta, categoria, router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        await load();
        if (!cancelled) {
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Error");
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
  }, [load]);

  async function remove(id: string, origen: LegalDocumento["origen"]) {
    if (origen === "rrhh") {
      return;
    }
    if (!window.confirm("¿Borrar este documento?")) {
      return;
    }
    const response = await fetch(`/api/admin/legal/documentos/${id}`, { method: "DELETE", credentials: "include" });
    if (response.ok) {
      setDocumentos((current) => current.filter((item) => item.id !== id));
    }
  }

  return (
    <div className="mt-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Categoría
            <AdminSelect value={categoria} onChange={(event) => setCategoria(event.target.value)}>
              <option value="">Todas</option>
              {LEGAL_CATEGORIAS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </AdminSelect>
          </label>
          <label className={adminLabelClass}>
            Vencimiento
            <AdminSelect value={alerta} onChange={(event) => setAlerta(event.target.value)}>
              <option value="">Todos</option>
              {ALERTAS_VENCIMIENTO.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </AdminSelect>
          </label>
        </div>
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="rounded-full px-4 text-sm font-bold text-white"
          style={{ minHeight: 44, backgroundColor: brand.green }}
        >
          Subir documento
        </button>
      </div>
      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}
      {loading ? (
        <div className="mt-6 h-40 animate-pulse rounded-lg bg-gray-100" />
      ) : documentos.length === 0 ? (
        <p className="mt-6 text-sm text-brand-muted">No hay documentos con esos filtros.</p>
      ) : (
        <DataTable className="mt-5" tableClassName="min-w-[960px]">
          <DataTableHead>
            <DataTableTh>Título</DataTableTh>
            <DataTableTh>Categoría</DataTableTh>
            <DataTableTh>Entidad</DataTableTh>
            <DataTableTh>Vence</DataTableTh>
            <DataTableTh>Alerta</DataTableTh>
            <DataTableTh />
          </DataTableHead>
          <tbody>
            {documentos.map((doc) => {
              const color = VENCIMIENTO_COLOR[doc.vencimiento.nivel];
              return (
                <DataTableRow key={`${doc.origen}-${doc.id}`}>
                  <DataTableCell>
                    <p className="font-semibold">{doc.titulo}</p>
                    <p className="text-xs text-brand-muted">{doc.numeroReferencia || doc.filename || "—"}</p>
                  </DataTableCell>
                  <DataTableCell>{LEGAL_CATEGORIAS.find((item) => item.id === doc.categoria)?.label}</DataTableCell>
                  <DataTableCell>{doc.entidad || "—"}</DataTableCell>
                  <DataTableCell>{doc.fechaVencimiento ? formatDayKey(doc.fechaVencimiento) : "—"}</DataTableCell>
                  <DataTableCell>
                    <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ backgroundColor: color.bg, color: color.fg }}>
                      {doc.vencimiento.etiqueta}
                    </span>
                  </DataTableCell>
                  <DataTableCell>
                    {doc.tieneArchivo ? (
                      <a
                        href={
                          doc.origen === "rrhh" && doc.empleadoId
                            ? `/api/admin/rrhh/empleados/${doc.empleadoId}/documentos/${doc.id}`
                            : `/api/admin/legal/documentos/${doc.id}`
                        }
                        className="mr-3 text-sm font-bold"
                        style={{ color: brand.green }}
                        target="_blank"
                        rel="noreferrer"
                      >
                        Ver
                      </a>
                    ) : null}
                    {doc.origen === "rrhh" && doc.empleadoId ? (
                      <a href={`/admin/rrhh/${doc.empleadoId}`} className="text-sm font-bold" style={{ color: brand.green }}>
                        Expediente
                      </a>
                    ) : (
                      <button type="button" className="text-sm font-bold text-brand-muted" onClick={() => void remove(doc.id, doc.origen)}>
                        Borrar
                      </button>
                    )}
                  </DataTableCell>
                </DataTableRow>
              );
            })}
          </tbody>
        </DataTable>
      )}
      {creating ? (
        <DocumentoModal
          onClose={() => setCreating(false)}
          onSaved={(doc) => {
            setDocumentos((current) => [doc, ...current]);
            setCreating(false);
          }}
        />
      ) : null}
    </div>
  );
}

function DocumentoModal({ onClose, onSaved }: { onClose: () => void; onSaved: (doc: LegalDocumento) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    const formEl = event.currentTarget;
    const form = new FormData(formEl);
    try {
      const response = await fetch("/api/admin/legal/documentos", { method: "POST", credentials: "include", body: form });
      const body = (await response.json().catch(() => null)) as { documento?: LegalDocumento; error?: string } | null;
      if (!response.ok || !body?.documento) {
        throw new Error(body?.error || "No pudimos guardar");
      }
      onSaved(body.documento);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Cerrar" onClick={onClose} />
      <form
        className="relative z-10 max-h-full w-full max-w-lg overflow-y-auto rounded-[28px] bg-white p-6"
        onSubmit={(event) => void save(event)}
      >
        <h2 className="font-display text-2xl font-bold">Nuevo documento</h2>
        <label className={`${adminLabelClass} mt-4`}>
          Título
          <AdminInput name="titulo" required />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Categoría
          <AdminSelect name="categoria" defaultValue="corporativo_fiscal">
            {LEGAL_CATEGORIAS.filter((item) => item.id !== "laboral").map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Número / referencia
          <AdminInput name="numeroReferencia" />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Entidad / contraparte
          <AdminInput name="entidad" />
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Emisión
            <AdminInput type="date" name="fechaEmision" />
          </label>
          <label className={adminLabelClass}>
            Vencimiento
            <AdminInput type="date" name="fechaVencimiento" />
          </label>
        </div>
        <label className={`${adminLabelClass} mt-3`}>
          Estatus
          <AdminSelect name="estatus" defaultValue="vigente">
            {LEGAL_DOC_ESTADOS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Notas
          <AdminTextarea name="notas" rows={3} />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Archivo (PDF o imagen)
          <AdminInput name="archivo" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
        </label>
        {error ? (
          <p className="mt-3 text-sm" style={{ color: brand.error }}>
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-4 text-sm font-bold" style={{ minHeight: 44 }}>
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="rounded-full px-4 text-sm font-bold text-white" style={{ minHeight: 44, backgroundColor: brand.green }}>
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </div>
  );
}

function PrestamosTab() {
  const router = useRouter();
  const [prestamos, setPrestamos] = useState<Prestamo[]>([]);
  const [resumen, setResumen] = useState<PrestamosResumen | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [creating, setCreating] = useState(false);
  const [pagoId, setPagoId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const response = await fetch("/api/admin/legal/prestamos", { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as {
      prestamos?: Prestamo[];
      resumen?: PrestamosResumen;
      error?: string;
    } | null;
    if (!response.ok) {
      throw new Error(body?.error || "No pudimos cargar");
    }
    setPrestamos(body?.prestamos ?? []);
    setResumen(body?.resumen ?? null);
  }, [router]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        await load();
        if (!cancelled) {
          setError(null);
        }
      } catch (loadError) {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : "Error");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  return (
    <div className="mt-5">
      {resumen ? (
        <div className="grid gap-3 sm:grid-cols-3">
          <SummaryCard
            label="Deuda vigente"
            value={`${formatPrice(resumen.deudaVigenteDop)}${resumen.deudaVigenteUsd ? ` · US$${resumen.deudaVigenteUsd.toLocaleString("es-DO")}` : ""}`}
          />
          <SummaryCard
            label="Cuotas mensuales comprometidas"
            value={`${formatPrice(resumen.cuotasMensualesDop)}${resumen.cuotasMensualesUsd ? ` · US$${resumen.cuotasMensualesUsd.toLocaleString("es-DO")}` : ""}`}
          />
          <div className="rounded-2xl px-4 py-3" style={{ backgroundColor: "#F8FAF7" }}>
            <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">Próximos vencimientos</p>
            {resumen.proximos.length === 0 ? (
              <p className="mt-1 text-sm">Ninguno</p>
            ) : (
              <ul className="mt-1 text-sm">
                {resumen.proximos.map((item) => (
                  <li key={item.id}>
                    {formatDayKey(item.fecha)} · {item.acreedor}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      ) : null}

      <div className="mt-4 flex justify-end">
        <button
          type="button"
          onClick={() => setCreating(true)}
          className="rounded-full px-4 text-sm font-bold text-white"
          style={{ minHeight: 44, backgroundColor: brand.green }}
        >
          Registrar préstamo
        </button>
      </div>

      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}

      <DataTable className="mt-4" tableClassName="min-w-[980px]">
        <DataTableHead>
          <DataTableTh>Acreedor</DataTableTh>
          <DataTableTh numeric>Original</DataTableTh>
          <DataTableTh numeric>Saldo</DataTableTh>
          <DataTableTh>Cuota</DataTableTh>
          <DataTableTh>Próximo</DataTableTh>
          <DataTableTh>Estatus</DataTableTh>
          <DataTableTh />
        </DataTableHead>
        <tbody>
          {prestamos.map((prestamo) => (
            <DataTableRow key={prestamo.id}>
              <DataTableCell>
                <p className="font-semibold">{prestamo.acreedor}</p>
                <p className="text-xs text-brand-muted">{prestamo.concepto || prestamo.moneda}</p>
              </DataTableCell>
              <DataTableCell numeric>
                {prestamo.moneda === "USD" ? `US$${prestamo.montoOriginal}` : formatPrice(prestamo.montoOriginal)}
              </DataTableCell>
              <DataTableCell numeric>
                {prestamo.moneda === "USD" ? `US$${prestamo.saldoPendiente}` : formatPrice(prestamo.saldoPendiente)}
              </DataTableCell>
              <DataTableCell>
                {prestamo.cuotaPeriodica ? `${prestamo.moneda === "USD" ? "US$" : "RD$"}${prestamo.cuotaPeriodica}` : "—"} / {prestamo.frecuencia}
              </DataTableCell>
              <DataTableCell>{prestamo.proximoVencimiento ? formatDayKey(prestamo.proximoVencimiento) : "—"}</DataTableCell>
              <DataTableCell>{prestamo.estatus === "saldado" ? "Saldado" : "Vigente"}</DataTableCell>
              <DataTableCell>
                {prestamo.tieneArchivo ? (
                  <a href={`/api/admin/legal/prestamos/${prestamo.id}`} className="mr-3 text-sm font-bold" style={{ color: brand.green }} target="_blank" rel="noreferrer">
                    Contrato
                  </a>
                ) : null}
                {prestamo.estatus === "vigente" ? (
                  <button type="button" className="text-sm font-bold" style={{ color: brand.green }} onClick={() => setPagoId(prestamo.id)}>
                    Registrar pago
                  </button>
                ) : null}
              </DataTableCell>
            </DataTableRow>
          ))}
        </tbody>
      </DataTable>

      {creating ? (
        <PrestamoModal
          onClose={() => setCreating(false)}
          onSaved={() => {
            setCreating(false);
            void load();
          }}
        />
      ) : null}
      {pagoId ? (
        <PagoModal
          prestamo={prestamos.find((item) => item.id === pagoId)!}
          onClose={() => setPagoId(null)}
          onSaved={(prestamo) => {
            setPrestamos((current) => current.map((item) => (item.id === prestamo.id ? prestamo : item)));
            setPagoId(null);
            void load();
          }}
        />
      ) : null}
    </div>
  );
}

function SummaryCard({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded-2xl px-4 py-3" style={{ backgroundColor: "#F8FAF7" }}>
      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">{label}</p>
      <p className="mt-1 text-lg font-bold">{value}</p>
    </div>
  );
}

function PrestamoModal({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/legal/prestamos", {
        method: "POST",
        credentials: "include",
        body: new FormData(event.currentTarget),
      });
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      if (!response.ok) {
        throw new Error(body?.error || "No pudimos guardar");
      }
      onSaved();
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Cerrar" onClick={onClose} />
      <form className="relative z-10 max-h-full w-full max-w-lg overflow-y-auto rounded-[28px] bg-white p-6" onSubmit={(event) => void save(event)}>
        <h2 className="font-display text-2xl font-bold">Nuevo préstamo</h2>
        <label className={`${adminLabelClass} mt-4`}>
          Acreedor / entidad
          <AdminInput name="acreedor" required />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Concepto
          <AdminInput name="concepto" />
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Monto original
            <AdminInput name="montoOriginal" type="number" min="0" step="0.01" required />
          </label>
          <label className={adminLabelClass}>
            Moneda
            <AdminSelect name="moneda" defaultValue="DOP">
              {PRESTAMO_MONEDAS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </AdminSelect>
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Tasa de interés (% anual)
            <AdminInput name="tasaInteres" type="number" min="0" step="0.01" />
          </label>
          <label className={adminLabelClass}>
            Cuota periódica
            <AdminInput name="cuotaPeriodica" type="number" min="0" step="0.01" />
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Frecuencia
            <AdminSelect name="frecuencia" defaultValue="mensual">
              {PRESTAMO_FRECUENCIAS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </AdminSelect>
          </label>
          <label className={adminLabelClass}>
            Día de pago
            <AdminInput name="diaPago" type="number" min="1" max="31" />
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Inicio
            <AdminInput name="fechaInicio" type="date" defaultValue={todayDayKey()} required />
          </label>
          <label className={adminLabelClass}>
            Vencimiento
            <AdminInput name="fechaVencimiento" type="date" />
          </label>
        </div>
        <label className={`${adminLabelClass} mt-3`}>
          Estatus
          <AdminSelect name="estatus" defaultValue="vigente">
            {PRESTAMO_ESTADOS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Notas
          <AdminTextarea name="notas" rows={2} />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Contrato adjunto
          <AdminInput name="archivo" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
        </label>
        {error ? (
          <p className="mt-3 text-sm" style={{ color: brand.error }}>
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-4 text-sm font-bold" style={{ minHeight: 44 }}>
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="rounded-full px-4 text-sm font-bold text-white" style={{ minHeight: 44, backgroundColor: brand.green }}>
            {busy ? "Guardando…" : "Guardar"}
          </button>
        </div>
      </form>
    </div>
  );
}

function PagoModal({
  prestamo,
  onClose,
  onSaved,
}: {
  prestamo: Prestamo;
  onClose: () => void;
  onSaved: (prestamo: Prestamo) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/legal/prestamos/${prestamo.id}/pagos`, {
        method: "POST",
        credentials: "include",
        body: new FormData(event.currentTarget),
      });
      const body = (await response.json().catch(() => null)) as { prestamo?: Prestamo; error?: string } | null;
      if (!response.ok || !body?.prestamo) {
        throw new Error(body?.error || "No pudimos registrar el pago");
      }
      onSaved(body.prestamo);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos registrar");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Cerrar" onClick={onClose} />
      <form className="relative z-10 w-full max-w-md rounded-[28px] bg-white p-6" onSubmit={(event) => void save(event)}>
        <h2 className="font-display text-2xl font-bold">Pago · {prestamo.acreedor}</h2>
        <p className="mt-1 text-sm text-brand-muted">Saldo {formatPrice(prestamo.saldoPendiente)}</p>
        <label className={`${adminLabelClass} mt-4`}>
          Fecha
          <AdminInput name="fecha" type="date" defaultValue={todayDayKey()} required />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Monto
          <AdminInput name="monto" type="number" min="0.01" step="0.01" required />
        </label>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className={adminLabelClass}>
            Capital (opcional)
            <AdminInput name="capital" type="number" min="0" step="0.01" />
          </label>
          <label className={adminLabelClass}>
            Interés (opcional)
            <AdminInput name="interes" type="number" min="0" step="0.01" />
          </label>
        </div>
        <label className={`${adminLabelClass} mt-3`}>
          Comprobante
          <AdminInput name="archivo" type="file" accept="application/pdf,image/jpeg,image/png,image/webp" />
        </label>
        {error ? (
          <p className="mt-3 text-sm" style={{ color: brand.error }}>
            {error}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="rounded-full px-4 text-sm font-bold" style={{ minHeight: 44 }}>
            Cancelar
          </button>
          <button type="submit" disabled={busy} className="rounded-full px-4 text-sm font-bold text-white" style={{ minHeight: 44, backgroundColor: brand.green }}>
            {busy ? "Guardando…" : "Registrar"}
          </button>
        </div>
      </form>
    </div>
  );
}
