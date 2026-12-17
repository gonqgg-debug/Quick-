"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { AdminInput, AdminSelect, AdminTextarea, adminLabelClass } from "@/components/admin/AdminField";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableRow,
  DataTableTh,
} from "@/components/admin/DataTable";
import { formatDayKey, todayDayKey } from "@/lib/local-day";
import { formatPrice } from "@/lib/money";
import {
  EMPLEADO_ESTADOS,
  FRECUENCIAS_PAGO,
  SEMAFORO_COLORES,
  labelOfList,
  type Empleado,
  type EmpleadoEstatus,
  type FrecuenciaPago,
  type PayrollConfig,
  type TiendaResumen,
} from "@/lib/rrhh-shared";
import { brand } from "@/lib/theme";

type Draft = {
  nombreCompleto: string;
  cedula: string;
  telefono: string;
  correo: string;
  direccion: string;
  cargo: string;
  tiendaId: string;
  fechaIngreso: string;
  salarioBaseMensual: string;
  frecuenciaPago: FrecuenciaPago;
  banco: string;
  numeroCuenta: string;
  estatus: EmpleadoEstatus;
  notasInternas: string;
};

function emptyDraft(): Draft {
  return {
    nombreCompleto: "",
    cedula: "",
    telefono: "",
    correo: "",
    direccion: "",
    cargo: "",
    tiendaId: "",
    fechaIngreso: todayDayKey(),
    salarioBaseMensual: "",
    frecuenciaPago: "quincenal",
    banco: "",
    numeroCuenta: "",
    estatus: "activo",
    notasInternas: "",
  };
}

export function PruebaBadge({ nivel, etiqueta }: { nivel: Empleado["prueba"]["nivel"]; etiqueta: string }) {
  const color = SEMAFORO_COLORES[nivel];
  return (
    <span className="inline-flex rounded-full px-2 py-0.5 text-[11px] font-bold" style={{ backgroundColor: color.bg, color: color.fg }}>
      {etiqueta}
    </span>
  );
}

export function AdminRrhh() {
  const router = useRouter();
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [tiendas, setTiendas] = useState<TiendaResumen[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [estatus, setEstatus] = useState("");
  const [tiendaId, setTiendaId] = useState("");
  const [creating, setCreating] = useState(false);

  const query = useMemo(() => {
    const params = new URLSearchParams();
    if (q.trim()) {
      params.set("q", q.trim());
    }
    if (estatus) {
      params.set("estatus", estatus);
    }
    if (tiendaId) {
      params.set("tiendaId", tiendaId);
    }
    return params.toString();
  }, [q, estatus, tiendaId]);

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/rrhh/empleados${query ? `?${query}` : ""}`, { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as {
      empleados?: Empleado[];
      tiendas?: TiendaResumen[];
      error?: string;
    } | null;
    if (!response.ok) {
      throw new Error(body?.error || "No pudimos cargar los empleados");
    }
    setEmpleados(body?.empleados ?? []);
    setTiendas(body?.tiendas ?? []);
  }, [query, router]);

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
  }, [load]);

  return (
    <div className="mx-auto max-w-6xl">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">Equipo</p>
          <h1 className="font-display mt-1 text-2xl font-bold">RRHH y Nómina</h1>
          <p className="mt-1 text-sm text-brand-muted">Directorio, período de prueba de 90 días y recibos.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Link
            href="/admin/rrhh/nomina"
            className="rounded-full border border-[#E5E7EB] px-4 text-sm font-bold"
            style={{ minHeight: 44, display: "inline-flex", alignItems: "center" }}
          >
            Calcular nómina
          </Link>
          <button
            type="button"
            onClick={() => setCreating(true)}
            className="rounded-full px-4 text-sm font-bold text-white"
            style={{ minHeight: 44, backgroundColor: brand.green }}
          >
            Nuevo empleado
          </button>
        </div>
      </div>

      <div className="mt-5 grid gap-3 sm:grid-cols-3">
        <label className={adminLabelClass}>
          Buscar
          <AdminInput value={q} onChange={(event) => setQ(event.target.value)} placeholder="Nombre, cédula o cargo" />
        </label>
        <label className={adminLabelClass}>
          Estatus
          <AdminSelect value={estatus} onChange={(event) => setEstatus(event.target.value)}>
            <option value="">Todos</option>
            {EMPLEADO_ESTADOS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={adminLabelClass}>
          Tienda
          <AdminSelect value={tiendaId} onChange={(event) => setTiendaId(event.target.value)}>
            <option value="">Todas</option>
            {tiendas.map((tienda) => (
              <option key={tienda.id} value={tienda.id}>
                {tienda.nombre}
              </option>
            ))}
          </AdminSelect>
        </label>
      </div>

      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}

      {loading ? (
        <div className="mt-6 h-48 animate-pulse rounded-lg bg-gray-100" />
      ) : empleados.length === 0 ? (
        <div className="mt-6 rounded-lg px-5 py-14 text-center" style={{ backgroundColor: "#F8FAF7" }}>
          <p className="font-display text-xl font-bold">Todavía no hay empleados</p>
          <p className="mt-2 text-sm text-brand-muted">Crea el expediente del primero para calcular nómina.</p>
        </div>
      ) : (
        <DataTable className="mt-6" tableClassName="min-w-[980px]">
          <DataTableHead>
            <DataTableTh>Empleado</DataTableTh>
            <DataTableTh>Cargo / tienda</DataTableTh>
            <DataTableTh>Ingreso</DataTableTh>
            <DataTableTh numeric>Salario</DataTableTh>
            <DataTableTh>Estatus</DataTableTh>
            <DataTableTh>Período de prueba</DataTableTh>
          </DataTableHead>
          <tbody>
            {empleados.map((empleado) => (
              <DataTableRow key={empleado.id} onClick={() => router.push(`/admin/rrhh/${empleado.id}`)}>
                <DataTableCell>
                  <p className="font-semibold">{empleado.nombreCompleto}</p>
                  <p className="text-xs text-brand-muted">{empleado.cedula || "Sin cédula"}</p>
                </DataTableCell>
                <DataTableCell>
                  <p>{empleado.cargo || "—"}</p>
                  <p className="text-xs text-brand-muted">{empleado.tiendaNombre || "Sin tienda"}</p>
                </DataTableCell>
                <DataTableCell className="whitespace-nowrap">{formatDayKey(empleado.fechaIngreso)}</DataTableCell>
                <DataTableCell numeric>{formatPrice(empleado.salarioBaseMensual)}</DataTableCell>
                <DataTableCell>{labelOfList(EMPLEADO_ESTADOS, empleado.estatus)}</DataTableCell>
                <DataTableCell>
                  <PruebaBadge nivel={empleado.prueba.nivel} etiqueta={empleado.prueba.etiqueta} />
                  <p className="mt-1 text-xs text-brand-muted">
                    {empleado.prueba.diasTrabajados} días
                    {empleado.prueba.nivel !== "prestaciones" ? ` · faltan ${empleado.prueba.diasRestantes}` : ""}
                  </p>
                </DataTableCell>
              </DataTableRow>
            ))}
          </tbody>
        </DataTable>
      )}

      {creating ? (
        <EmpleadoModal
          tiendas={tiendas}
          onClose={() => setCreating(false)}
          onSaved={(empleado) => {
            setCreating(false);
            router.push(`/admin/rrhh/${empleado.id}`);
          }}
        />
      ) : null}

      <ParametrosNomina />
    </div>
  );
}

function ParametrosNomina() {
  const [open, setOpen] = useState(false);
  const [parametros, setParametros] = useState<PayrollConfig | null>(null);
  const [donde, setDonde] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open || parametros) {
      return;
    }
    void (async () => {
      const response = await fetch("/api/admin/rrhh/parametros", { credentials: "include" });
      const body = (await response.json().catch(() => null)) as { parametros?: PayrollConfig; donde?: string; error?: string } | null;
      if (!response.ok || !body?.parametros) {
        setError(body?.error || "No pudimos cargar los parámetros");
        return;
      }
      setParametros(body.parametros);
      setDonde(body.donde ?? "");
    })();
  }, [open, parametros]);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!parametros) {
      return;
    }
    setSaving(true);
    setError(null);
    const form = new FormData(event.currentTarget);
    const num = (key: string) => Number(form.get(key));
    try {
      const response = await fetch("/api/admin/rrhh/parametros", {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...parametros,
          empresaRazonSocial: String(form.get("empresaRazonSocial") ?? ""),
          empresaRnc: String(form.get("empresaRnc") ?? ""),
          diasSalarioMes: num("diasSalarioMes"),
          afpEmpleado: num("afpEmpleado"),
          sfsEmpleado: num("sfsEmpleado"),
          afpPatronal: num("afpPatronal"),
          sfsPatronal: num("sfsPatronal"),
          srlPatronal: num("srlPatronal"),
          infotepPatronal: num("infotepPatronal"),
          topeCotizableMensual: num("topeCotizableMensual"),
          topeSfsMensual: num("topeSfsMensual"),
          topeAfpMensual: num("topeAfpMensual"),
          topeSrlMensual: num("topeSrlMensual"),
          vacacionesDiasAnio: num("vacacionesDiasAnio"),
          vacacionesDiasCincoAnios: num("vacacionesDiasCincoAnios"),
          vacacionesMinimoMeses: num("vacacionesMinimoMeses"),
        }),
      });
      const body = (await response.json().catch(() => null)) as { parametros?: PayrollConfig; error?: string } | null;
      if (!response.ok || !body?.parametros) {
        throw new Error(body?.error || "No pudimos guardar");
      }
      setParametros(body.parametros);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <section className="mt-10 rounded-lg border border-[#E5E7EB] bg-white p-5">
      <button type="button" className="flex w-full items-center justify-between text-left" onClick={() => setOpen((value) => !value)}>
        <span>
          <h2 className="font-display text-lg font-bold">Parámetros de nómina RD</h2>
          <p className="text-sm text-brand-muted">TSS, ISR y prestaciones. Los recibos ya cerrados no cambian.</p>
        </span>
        <span className="text-sm font-bold" style={{ color: brand.green }}>
          {open ? "Ocultar" : "Editar"}
        </span>
      </button>
      {open ? (
        parametros ? (
          <form className="mt-4 grid gap-3 sm:grid-cols-2" onSubmit={(event) => void save(event)}>
            <p className="sm:col-span-2 text-xs text-brand-muted">
              Constantes y fórmulas: <code>{donde || "lib/payroll-config.ts"}</code>. Las tasas van en decimal (0.0287 = 2.87%).
            </p>
            <label className={adminLabelClass}>
              Razón social en el recibo
              <AdminInput name="empresaRazonSocial" defaultValue={parametros.empresaRazonSocial} />
            </label>
            <label className={adminLabelClass}>
              RNC
              <AdminInput name="empresaRnc" defaultValue={parametros.empresaRnc} />
            </label>
            {(
              [
                ["diasSalarioMes", "Días de salario / mes", parametros.diasSalarioMes],
                ["afpEmpleado", "AFP empleado", parametros.afpEmpleado],
                ["sfsEmpleado", "SFS empleado", parametros.sfsEmpleado],
                ["afpPatronal", "AFP patronal", parametros.afpPatronal],
                ["sfsPatronal", "SFS patronal", parametros.sfsPatronal],
                ["srlPatronal", "SRL patronal", parametros.srlPatronal],
                ["infotepPatronal", "INFOTEP patronal", parametros.infotepPatronal],
                ["topeSfsMensual", "Tope SFS mensual", parametros.topeSfsMensual],
                ["topeAfpMensual", "Tope AFP mensual", parametros.topeAfpMensual],
                ["topeSrlMensual", "Tope SRL mensual", parametros.topeSrlMensual],
                ["topeCotizableMensual", "Tope cotizable (respaldo)", parametros.topeCotizableMensual],
                ["vacacionesDiasAnio", "Vacaciones días / año", parametros.vacacionesDiasAnio],
                ["vacacionesDiasCincoAnios", "Vacaciones días a 5 años", parametros.vacacionesDiasCincoAnios],
                ["vacacionesMinimoMeses", "Vacaciones mínimo meses", parametros.vacacionesMinimoMeses],
              ] as const
            ).map(([name, label, value]) => (
              <label key={name} className={adminLabelClass}>
                {label}
                <AdminInput name={name} type="number" step="any" min="0" defaultValue={String(value)} />
              </label>
            ))}
            {error ? (
              <p className="sm:col-span-2 text-sm" style={{ color: brand.error }}>
                {error}
              </p>
            ) : null}
            <div className="sm:col-span-2">
              <button
                type="submit"
                disabled={saving}
                className="rounded-full px-4 text-sm font-bold text-white"
                style={{ minHeight: 44, backgroundColor: brand.green }}
              >
                {saving ? "Guardando…" : "Guardar parámetros"}
              </button>
            </div>
          </form>
        ) : (
          <p className="mt-3 text-sm text-brand-muted">{error || "Cargando…"}</p>
        )
      ) : null}
    </section>
  );
}

function EmpleadoModal({
  tiendas,
  onClose,
  onSaved,
}: {
  tiendas: TiendaResumen[];
  onClose: () => void;
  onSaved: (empleado: Empleado) => void;
}) {
  const [draft, setDraft] = useState<Draft>(emptyDraft);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const nombreRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    window.requestAnimationFrame(() => nombreRef.current?.focus());
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  async function save() {
    setSaving(true);
    setFormError(null);
    try {
      const response = await fetch("/api/admin/rrhh/empleados", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombreCompleto: draft.nombreCompleto.trim(),
          cedula: draft.cedula.trim() || null,
          telefono: draft.telefono.trim() || null,
          correo: draft.correo.trim() || null,
          direccion: draft.direccion.trim() || null,
          cargo: draft.cargo.trim() || null,
          tiendaId: draft.tiendaId || null,
          fechaIngreso: draft.fechaIngreso,
          salarioBaseMensual: Number(draft.salarioBaseMensual || 0),
          frecuenciaPago: draft.frecuenciaPago,
          banco: draft.banco.trim() || null,
          numeroCuenta: draft.numeroCuenta.trim() || null,
          estatus: draft.estatus,
          notasInternas: draft.notasInternas.trim() || null,
        }),
      });
      const body = (await response.json().catch(() => null)) as { empleado?: Empleado; error?: string } | null;
      if (!response.ok || !body?.empleado) {
        throw new Error(body?.error || "No pudimos guardar");
      }
      onSaved(body.empleado);
    } catch (saveError) {
      setFormError(saveError instanceof Error ? saveError.message : "No pudimos guardar");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center px-4 py-6">
      <button type="button" className="absolute inset-0 bg-black/40" aria-label="Cerrar" onClick={onClose} />
      <form
        role="dialog"
        aria-modal="true"
        className="relative z-10 max-h-full w-full max-w-lg overflow-y-auto rounded-[28px] bg-white p-6"
        style={{ boxShadow: "0 24px 64px rgba(26, 26, 26, 0.18)", color: brand.ink }}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">RRHH</p>
        <h2 className="font-display mt-1 text-2xl font-bold">Nuevo empleado</h2>
        <label className={`${adminLabelClass} mt-5`}>
          Nombre completo
          <AdminInput
            ref={nombreRef}
            required
            value={draft.nombreCompleto}
            onChange={(event) => setDraft((current) => ({ ...current, nombreCompleto: event.target.value }))}
          />
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Cédula
            <AdminInput value={draft.cedula} onChange={(event) => setDraft((current) => ({ ...current, cedula: event.target.value }))} />
          </label>
          <label className={adminLabelClass}>
            Teléfono
            <AdminInput value={draft.telefono} onChange={(event) => setDraft((current) => ({ ...current, telefono: event.target.value }))} />
          </label>
        </div>
        <label className={`${adminLabelClass} mt-3`}>
          Correo
          <AdminInput type="email" value={draft.correo} onChange={(event) => setDraft((current) => ({ ...current, correo: event.target.value }))} />
        </label>
        <label className={`${adminLabelClass} mt-3`}>
          Dirección
          <AdminInput value={draft.direccion} onChange={(event) => setDraft((current) => ({ ...current, direccion: event.target.value }))} />
        </label>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Cargo
            <AdminInput value={draft.cargo} onChange={(event) => setDraft((current) => ({ ...current, cargo: event.target.value }))} />
          </label>
          <label className={adminLabelClass}>
            Tienda
            <AdminSelect value={draft.tiendaId} onChange={(event) => setDraft((current) => ({ ...current, tiendaId: event.target.value }))}>
              <option value="">Sin asignar</option>
              {tiendas.map((tienda) => (
                <option key={tienda.id} value={tienda.id}>
                  {tienda.nombre}
                </option>
              ))}
            </AdminSelect>
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Fecha de ingreso
            <AdminInput
              type="date"
              required
              value={draft.fechaIngreso}
              onChange={(event) => setDraft((current) => ({ ...current, fechaIngreso: event.target.value }))}
            />
          </label>
          <label className={adminLabelClass}>
            Salario mensual (DOP)
            <AdminInput
              type="number"
              min="0"
              step="0.01"
              required
              value={draft.salarioBaseMensual}
              onChange={(event) => setDraft((current) => ({ ...current, salarioBaseMensual: event.target.value }))}
            />
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Frecuencia
            <AdminSelect
              value={draft.frecuenciaPago}
              onChange={(event) => setDraft((current) => ({ ...current, frecuenciaPago: event.target.value as FrecuenciaPago }))}
            >
              {FRECUENCIAS_PAGO.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </AdminSelect>
          </label>
          <label className={adminLabelClass}>
            Estatus
            <AdminSelect
              value={draft.estatus}
              onChange={(event) => setDraft((current) => ({ ...current, estatus: event.target.value as EmpleadoEstatus }))}
            >
              {EMPLEADO_ESTADOS.map((item) => (
                <option key={item.id} value={item.id}>
                  {item.label}
                </option>
              ))}
            </AdminSelect>
          </label>
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <label className={adminLabelClass}>
            Banco
            <AdminInput value={draft.banco} onChange={(event) => setDraft((current) => ({ ...current, banco: event.target.value }))} />
          </label>
          <label className={adminLabelClass}>
            Número de cuenta
            <AdminInput value={draft.numeroCuenta} onChange={(event) => setDraft((current) => ({ ...current, numeroCuenta: event.target.value }))} />
          </label>
        </div>
        <label className={`${adminLabelClass} mt-3`}>
          Notas internas
          <AdminTextarea
            rows={3}
            value={draft.notasInternas}
            onChange={(event) => setDraft((current) => ({ ...current, notasInternas: event.target.value }))}
          />
        </label>
        {formError ? (
          <p className="mt-4 text-sm" style={{ color: brand.error }}>
            {formError}
          </p>
        ) : null}
        <div className="mt-5 flex justify-end gap-2">
          <button type="button" className="rounded-full px-4 text-sm font-bold" style={{ minHeight: 44 }} onClick={onClose}>
            Cancelar
          </button>
          <button
            type="submit"
            disabled={saving}
            className="rounded-full px-4 text-sm font-bold text-white"
            style={{ minHeight: 44, backgroundColor: brand.green }}
          >
            {saving ? "Guardando…" : "Crear expediente"}
          </button>
        </div>
      </form>
    </div>
  );
}
