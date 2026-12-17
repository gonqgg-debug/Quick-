"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { PruebaBadge } from "@/components/admin/AdminRrhh";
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
  EMPLEADO_DOC_TIPOS,
  EMPLEADO_ESTADOS,
  FRECUENCIAS_PAGO,
  labelOfList,
  liquidacionDe,
  type Empleado,
  type EmpleadoDocumento,
  type EmpleadoDocTipo,
  type LiquidacionEstimada,
  type NominaResumenEmpleado,
  type PayrollConfig,
  type TiendaResumen,
} from "@/lib/rrhh-shared";
import { brand } from "@/lib/theme";

type Profile = {
  empleado: Empleado;
  documentos: EmpleadoDocumento[];
  nominas: NominaResumenEmpleado[];
  parametros: PayrollConfig;
  liquidacion: LiquidacionEstimada;
  tiendas: TiendaResumen[];
};

export function AdminEmpleado({ empleadoId }: { empleadoId: string }) {
  const router = useRouter();
  const [profile, setProfile] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/rrhh/empleados/${empleadoId}`, { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as (Profile & { error?: string }) | null;
    if (!response.ok || !body?.empleado) {
      throw new Error(body?.error || "No pudimos cargar el expediente");
    }
    setProfile(body);
  }, [empleadoId, router]);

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

  async function save(patch: Record<string, unknown>) {
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/rrhh/empleados/${empleadoId}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await response.json().catch(() => null)) as { empleado?: Empleado; error?: string } | null;
      if (!response.ok || !body?.empleado) {
        throw new Error(body?.error || "No pudimos guardar");
      }
      setProfile((current) =>
        current
          ? {
              ...current,
              empleado: body.empleado!,
              liquidacion: liquidacionDe(body.empleado!, current.parametros),
            }
          : current
      );
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar");
    } finally {
      setSaving(false);
    }
  }

  if (loading) {
    return <div className="mx-auto max-w-5xl h-64 animate-pulse rounded-lg bg-gray-100" />;
  }
  if (!profile) {
    return (
      <div className="mx-auto max-w-5xl">
        <p className="rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error || "El empleado no existe"}
        </p>
        <Link href="/admin/rrhh" className="mt-4 inline-block text-sm font-bold" style={{ color: brand.green }}>
          Volver al directorio
        </Link>
      </div>
    );
  }

  const { empleado, documentos, nominas, liquidacion } = profile;

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/admin/rrhh" className="text-sm font-bold" style={{ color: brand.green }}>
        ← Directorio
      </Link>
      <div className="mt-3 flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">Expediente</p>
          <h1 className="font-display mt-1 text-2xl font-bold">{empleado.nombreCompleto}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <PruebaBadge nivel={empleado.prueba.nivel} etiqueta={empleado.prueba.etiqueta} />
            <span className="text-sm text-brand-muted">
              {empleado.prueba.diasTrabajados} días trabajados
              {empleado.prueba.nivel !== "prestaciones" ? ` · ${empleado.prueba.diasRestantes} para el mes 3` : ""}
            </span>
          </div>
        </div>
        <Link
          href={`/admin/rrhh/nomina/nueva?empleadoId=${empleado.id}`}
          className="rounded-full px-4 text-sm font-bold text-white"
          style={{ minHeight: 44, display: "inline-flex", alignItems: "center", backgroundColor: brand.green }}
        >
          Calcular nómina
        </Link>
      </div>

      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}

      <form
        className="mt-6 grid gap-3 rounded-lg border border-[#E5E7EB] bg-white p-5 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          const form = new FormData(event.currentTarget);
          void save({
            nombreCompleto: form.get("nombreCompleto"),
            cedula: form.get("cedula"),
            telefono: form.get("telefono"),
            correo: form.get("correo"),
            direccion: form.get("direccion"),
            cargo: form.get("cargo"),
            tiendaId: form.get("tiendaId") || null,
            fechaIngreso: form.get("fechaIngreso"),
            salarioBaseMensual: Number(form.get("salarioBaseMensual") || 0),
            frecuenciaPago: form.get("frecuenciaPago"),
            banco: form.get("banco"),
            numeroCuenta: form.get("numeroCuenta"),
            estatus: form.get("estatus"),
            notasInternas: form.get("notasInternas"),
          });
        }}
      >
        <h2 className="font-display text-lg font-bold sm:col-span-2">Datos generales y laborales</h2>
        <Field name="nombreCompleto" label="Nombre completo" defaultValue={empleado.nombreCompleto} required />
        <Field name="cedula" label="Cédula" defaultValue={empleado.cedula ?? ""} />
        <Field name="telefono" label="Teléfono" defaultValue={empleado.telefono ?? ""} />
        <Field name="correo" label="Correo" defaultValue={empleado.correo ?? ""} />
        <Field name="direccion" label="Dirección" defaultValue={empleado.direccion ?? ""} className="sm:col-span-2" />
        <Field name="cargo" label="Cargo" defaultValue={empleado.cargo ?? ""} />
        <label className={adminLabelClass}>
          Tienda
          <AdminSelect name="tiendaId" defaultValue={empleado.tiendaId ?? ""}>
            <option value="">Sin asignar</option>
            {(profile.tiendas ?? []).map((tienda) => (
              <option key={tienda.id} value={tienda.id}>
                {tienda.nombre}
              </option>
            ))}
          </AdminSelect>
        </label>
        <Field name="fechaIngreso" label="Fecha de ingreso" type="date" defaultValue={empleado.fechaIngreso} required />
        <Field name="salarioBaseMensual" label="Salario base mensual" type="number" defaultValue={String(empleado.salarioBaseMensual)} required />
        <label className={adminLabelClass}>
          Frecuencia de pago
          <AdminSelect name="frecuenciaPago" defaultValue={empleado.frecuenciaPago}>
            {FRECUENCIAS_PAGO.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={adminLabelClass}>
          Estatus
          <AdminSelect name="estatus" defaultValue={empleado.estatus}>
            {EMPLEADO_ESTADOS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <Field name="banco" label="Banco" defaultValue={empleado.banco ?? ""} />
        <Field name="numeroCuenta" label="Número de cuenta" defaultValue={empleado.numeroCuenta ?? ""} />
        <label className={`${adminLabelClass} sm:col-span-2`}>
          Notas internas
          <AdminTextarea name="notasInternas" rows={3} defaultValue={empleado.notasInternas ?? ""} />
        </label>
        <div className="sm:col-span-2 flex justify-end">
          <button
            type="submit"
            disabled={saving}
            className="rounded-full px-4 text-sm font-bold text-white"
            style={{ minHeight: 44, backgroundColor: brand.green }}
          >
            {saving ? "Guardando…" : "Guardar expediente"}
          </button>
        </div>
      </form>

      <section className="mt-6 rounded-lg border border-[#E5E7EB] bg-white p-5">
        <h2 className="font-display text-lg font-bold">Estimado de liquidación al día de hoy</h2>
        <p className="mt-1 text-sm text-brand-muted">{liquidacion.aviso}</p>
        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <MoneyCard label={`Preaviso (${liquidacion.preavisoDias} d)`} value={liquidacion.preaviso} />
          <MoneyCard label={`Auxilio de cesantía (${liquidacion.cesantiaDias} d)`} value={liquidacion.cesantia} />
          <MoneyCard label={`Vacaciones (${liquidacion.vacacionesDias} d)`} value={liquidacion.vacaciones} />
          <MoneyCard label="Regalía pascual proporcional" value={liquidacion.regalia} />
        </div>
        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <MoneyCard
            label="Total desahucio / despido sin causa"
            hint="Preaviso + cesantía + vacaciones + regalía"
            value={liquidacion.totalDesahucio}
            emphasize
          />
          <MoneyCard
            label="Total derechos adquiridos"
            hint="Solo vacaciones + regalía. Útil para renuncia o salida antes de 3 meses."
            value={liquidacion.totalDerechosAdquiridos}
          />
        </div>
      </section>

      <DocumentosSection empleadoId={empleado.id} documentos={documentos} onChange={setProfile} />

      <section className="mt-6">
        <h2 className="font-display text-lg font-bold">Historial de nóminas</h2>
        {nominas.length === 0 ? (
          <p className="mt-2 text-sm text-brand-muted">Todavía no hay recibos para esta persona.</p>
        ) : (
          <DataTable className="mt-3" tableClassName="min-w-[640px]">
            <DataTableHead>
              <DataTableTh>Período</DataTableTh>
              <DataTableTh>Pago</DataTableTh>
              <DataTableTh>Estado</DataTableTh>
              <DataTableTh numeric>Neto</DataTableTh>
              <DataTableTh />
            </DataTableHead>
            <tbody>
              {nominas.map((nomina) => (
                <DataTableRow key={`${nomina.id}-${nomina.fechaInicio}`}>
                  <DataTableCell>
                    {formatDayKey(nomina.fechaInicio)} – {formatDayKey(nomina.fechaFin)}
                  </DataTableCell>
                  <DataTableCell>{nomina.fechaPago ? formatDayKey(nomina.fechaPago) : "—"}</DataTableCell>
                  <DataTableCell>{nomina.estado === "cerrada" ? "Cerrada" : "Borrador"}</DataTableCell>
                  <DataTableCell numeric>{formatPrice(nomina.neto)}</DataTableCell>
                  <DataTableCell>
                    <Link href={`/admin/rrhh/nomina/${nomina.id}`} className="text-sm font-bold" style={{ color: brand.green }}>
                      Ver recibo
                    </Link>
                  </DataTableCell>
                </DataTableRow>
              ))}
            </tbody>
          </DataTable>
        )}
      </section>
    </div>
  );
}

function Field({
  name,
  label,
  defaultValue,
  type = "text",
  required,
  className,
}: {
  name: string;
  label: string;
  defaultValue: string;
  type?: string;
  required?: boolean;
  className?: string;
}) {
  return (
    <label className={`${adminLabelClass} ${className ?? ""}`}>
      {label}
      <AdminInput name={name} type={type} defaultValue={defaultValue} required={required} step={type === "number" ? "0.01" : undefined} />
    </label>
  );
}

function MoneyCard({
  label,
  value,
  emphasize,
  hint,
}: {
  label: string;
  value: number;
  emphasize?: boolean;
  hint?: string;
}) {
  return (
    <div className="rounded-2xl px-4 py-3" style={{ backgroundColor: emphasize ? brand.paleGreen : "#F8FAF7" }}>
      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums">{formatPrice(value)}</p>
      {hint ? <p className="mt-1 text-xs text-brand-muted">{hint}</p> : null}
    </div>
  );
}

function DocumentosSection({
  empleadoId,
  documentos,
  onChange,
}: {
  empleadoId: string;
  documentos: EmpleadoDocumento[];
  onChange: (updater: (current: Profile | null) => Profile | null) => void;
}) {
  const [tipo, setTipo] = useState<EmpleadoDocTipo>("contrato");
  const [nota, setNota] = useState("");
  const [fecha, setFecha] = useState(todayDayKey());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function upload(file: File) {
    setBusy(true);
    setError(null);
    try {
      const form = new FormData();
      form.set("archivo", file);
      form.set("tipo", tipo);
      form.set("nota", nota);
      form.set("fecha", fecha);
      const response = await fetch(`/api/admin/rrhh/empleados/${empleadoId}/documentos`, {
        method: "POST",
        credentials: "include",
        body: form,
      });
      const body = (await response.json().catch(() => null)) as { documento?: EmpleadoDocumento; error?: string } | null;
      if (!response.ok || !body?.documento) {
        throw new Error(body?.error || "No pudimos subir el archivo");
      }
      onChange((current) => (current ? { ...current, documentos: [body.documento!, ...current.documentos] } : current));
      setNota("");
    } catch (uploadError) {
      setError(uploadError instanceof Error ? uploadError.message : "No pudimos subir");
    } finally {
      setBusy(false);
    }
  }

  async function remove(docId: string) {
    if (!window.confirm("¿Borrar este documento del expediente?")) {
      return;
    }
    const response = await fetch(`/api/admin/rrhh/empleados/${empleadoId}/documentos/${docId}`, {
      method: "DELETE",
      credentials: "include",
    });
    if (!response.ok) {
      const body = (await response.json().catch(() => null)) as { error?: string } | null;
      setError(body?.error || "No pudimos borrar");
      return;
    }
    onChange((current) => (current ? { ...current, documentos: current.documentos.filter((item) => item.id !== docId) } : current));
  }

  return (
    <section className="mt-6 rounded-lg border border-[#E5E7EB] bg-white p-5">
      <h2 className="font-display text-lg font-bold">Documentos del empleado</h2>
      <div className="mt-3 grid gap-3 sm:grid-cols-4">
        <label className={adminLabelClass}>
          Tipo
          <AdminSelect value={tipo} onChange={(event) => setTipo(event.target.value as EmpleadoDocTipo)}>
            {EMPLEADO_DOC_TIPOS.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={adminLabelClass}>
          Fecha
          <AdminInput type="date" value={fecha} onChange={(event) => setFecha(event.target.value)} />
        </label>
        <label className={`${adminLabelClass} sm:col-span-2`}>
          Nota
          <AdminInput value={nota} onChange={(event) => setNota(event.target.value)} />
        </label>
      </div>
      <label className="mt-3 inline-flex cursor-pointer items-center rounded-full px-4 text-sm font-bold text-white" style={{ minHeight: 44, backgroundColor: brand.green }}>
        {busy ? "Subiendo…" : "Subir PDF o imagen"}
        <input
          type="file"
          accept="application/pdf,image/jpeg,image/png,image/webp"
          className="hidden"
          disabled={busy}
          onChange={(event) => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) {
              void upload(file);
            }
          }}
        />
      </label>
      {error ? (
        <p className="mt-2 text-sm" style={{ color: brand.error }}>
          {error}
        </p>
      ) : null}
      {documentos.length === 0 ? (
        <p className="mt-3 text-sm text-brand-muted">Sin archivos todavía.</p>
      ) : (
        <ul className="mt-4 divide-y divide-[#F1F5F9]">
          {documentos.map((doc) => (
            <li key={doc.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
              <div>
                <p className="font-semibold">{labelOfList(EMPLEADO_DOC_TIPOS, doc.tipo)}</p>
                <p className="text-xs text-brand-muted">
                  {formatDayKey(doc.fecha)}
                  {doc.nota ? ` · ${doc.nota}` : ""}
                </p>
              </div>
              <div className="flex gap-3">
                <a
                  href={`/api/admin/rrhh/empleados/${empleadoId}/documentos/${doc.id}`}
                  target="_blank"
                  rel="noreferrer"
                  className="font-bold"
                  style={{ color: brand.green }}
                >
                  Ver
                </a>
                <button type="button" className="font-bold text-brand-muted" onClick={() => void remove(doc.id)}>
                  Eliminar
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
