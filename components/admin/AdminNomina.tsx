"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { AdminInput, AdminSelect, adminLabelClass } from "@/components/admin/AdminField";
import {
  DataTable,
  DataTableCell,
  DataTableHead,
  DataTableRow,
  DataTableTh,
} from "@/components/admin/DataTable";
import { formatDayKey, todayDayKey } from "@/lib/local-day";
import { formatPrice, toMoney } from "@/lib/money";
import {
  NOMINA_TIPOS_PERIODO,
  labelOfList,
  type Empleado,
  type Nomina,
  type NominaLinea,
  type NominaTipoPeriodo,
  type TiendaResumen,
} from "@/lib/rrhh-shared";
import { brand } from "@/lib/theme";

function periodDefaults(tipo: NominaTipoPeriodo): { inicio: string; fin: string } {
  const today = todayDayKey();
  const year = today.slice(0, 4);
  const month = today.slice(5, 7);
  if (tipo === "quincena_1") {
    return { inicio: `${year}-${month}-01`, fin: `${year}-${month}-15` };
  }
  if (tipo === "quincena_2") {
    const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
    return { inicio: `${year}-${month}-16`, fin: `${year}-${month}-${String(last).padStart(2, "0")}` };
  }
  const last = new Date(Date.UTC(Number(year), Number(month), 0)).getUTCDate();
  return { inicio: `${year}-${month}-01`, fin: `${year}-${month}-${String(last).padStart(2, "0")}` };
}

export function AdminNominaLista() {
  const router = useRouter();
  const params = useSearchParams();
  const empleadoId = params.get("empleadoId") ?? "";
  const [nominas, setNominas] = useState<Nomina[]>([]);
  const [empleados, setEmpleados] = useState<Empleado[]>([]);
  const [tiendas, setTiendas] = useState<TiendaResumen[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [tipoPeriodo, setTipoPeriodo] = useState<NominaTipoPeriodo>(empleadoId ? "quincena_1" : "quincena_1");
  const defaults = useMemo(() => periodDefaults(tipoPeriodo), [tipoPeriodo]);
  const [fechaInicio, setFechaInicio] = useState(defaults.inicio);
  const [fechaFin, setFechaFin] = useState(defaults.fin);
  const [alcance, setAlcance] = useState(empleadoId ? "empleado" : "todos");
  const [tiendaId, setTiendaId] = useState("");
  const [empleadoSel, setEmpleadoSel] = useState(empleadoId);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    const next = periodDefaults(tipoPeriodo);
    setFechaInicio(next.inicio);
    setFechaFin(next.fin);
  }, [tipoPeriodo]);

  const load = useCallback(async () => {
    const [nominaRes, empRes] = await Promise.all([
      fetch("/api/admin/rrhh/nominas", { credentials: "include" }),
      fetch("/api/admin/rrhh/empleados?estatus=activo", { credentials: "include" }),
    ]);
    if (nominaRes.status === 401 || empRes.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const nominaBody = (await nominaRes.json().catch(() => null)) as { nominas?: Nomina[]; error?: string } | null;
    const empBody = (await empRes.json().catch(() => null)) as { empleados?: Empleado[]; tiendas?: TiendaResumen[]; error?: string } | null;
    if (!nominaRes.ok) {
      throw new Error(nominaBody?.error || "No pudimos cargar las nóminas");
    }
    if (!empRes.ok) {
      throw new Error(empBody?.error || "No pudimos cargar los empleados");
    }
    setNominas(nominaBody?.nominas ?? []);
    setEmpleados(empBody?.empleados ?? []);
    setTiendas(empBody?.tiendas ?? []);
  }, [router]);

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

  async function calcular() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch("/api/admin/rrhh/nominas", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tipoPeriodo,
          fechaInicio,
          fechaFin,
          alcance,
          empleadoId: alcance === "empleado" ? empleadoSel : null,
          tiendaId: alcance === "tienda" ? tiendaId : null,
          fechaPago: todayDayKey(),
        }),
      });
      const body = (await response.json().catch(() => null)) as { nomina?: Nomina; error?: string } | null;
      if (!response.ok || !body?.nomina) {
        throw new Error(body?.error || "No pudimos calcular");
      }
      router.push(`/admin/rrhh/nomina/${body.nomina.id}`);
    } catch (calcError) {
      setError(calcError instanceof Error ? calcError.message : "No pudimos calcular");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-5xl">
      <Link href="/admin/rrhh" className="text-sm font-bold" style={{ color: brand.green }}>
        ← RRHH
      </Link>
      <h1 className="font-display mt-2 text-2xl font-bold">Calcular nómina</h1>
      <p className="mt-1 text-sm text-brand-muted">Paso 1: elige el período. Después podrás ajustar montos antes de cerrar.</p>

      <form
        className="mt-5 grid gap-3 rounded-lg border border-[#E5E7EB] bg-white p-5 sm:grid-cols-2"
        onSubmit={(event) => {
          event.preventDefault();
          void calcular();
        }}
      >
        <label className={adminLabelClass}>
          Período
          <AdminSelect value={tipoPeriodo} onChange={(event) => setTipoPeriodo(event.target.value as NominaTipoPeriodo)}>
            {NOMINA_TIPOS_PERIODO.map((item) => (
              <option key={item.id} value={item.id}>
                {item.label}
              </option>
            ))}
          </AdminSelect>
        </label>
        <label className={adminLabelClass}>
          Alcance
          <AdminSelect value={alcance} onChange={(event) => setAlcance(event.target.value)}>
            <option value="todos">Toda la tienda / todos</option>
            <option value="tienda">Una sucursal</option>
            <option value="empleado">Un empleado</option>
          </AdminSelect>
        </label>
        <label className={adminLabelClass}>
          Fecha inicio
          <AdminInput type="date" value={fechaInicio} onChange={(event) => setFechaInicio(event.target.value)} required />
        </label>
        <label className={adminLabelClass}>
          Fecha fin
          <AdminInput type="date" value={fechaFin} onChange={(event) => setFechaFin(event.target.value)} required />
        </label>
        {alcance === "tienda" ? (
          <label className={`${adminLabelClass} sm:col-span-2`}>
            Sucursal
            <AdminSelect value={tiendaId} onChange={(event) => setTiendaId(event.target.value)} required>
              <option value="">Elige</option>
              {tiendas.map((tienda) => (
                <option key={tienda.id} value={tienda.id}>
                  {tienda.nombre}
                </option>
              ))}
            </AdminSelect>
          </label>
        ) : null}
        {alcance === "empleado" ? (
          <label className={`${adminLabelClass} sm:col-span-2`}>
            Empleado
            <AdminSelect value={empleadoSel} onChange={(event) => setEmpleadoSel(event.target.value)} required>
              <option value="">Elige</option>
              {empleados.map((empleado) => (
                <option key={empleado.id} value={empleado.id}>
                  {empleado.nombreCompleto}
                </option>
              ))}
            </AdminSelect>
          </label>
        ) : null}
        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="rounded-full px-4 text-sm font-bold text-white"
            style={{ minHeight: 44, backgroundColor: brand.green }}
          >
            {busy ? "Calculando…" : "Calcular y revisar"}
          </button>
        </div>
      </form>

      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}

      <h2 className="font-display mt-8 text-lg font-bold">Nóminas recientes</h2>
      {loading ? (
        <div className="mt-3 h-32 animate-pulse rounded-lg bg-gray-100" />
      ) : nominas.length === 0 ? (
        <p className="mt-2 text-sm text-brand-muted">Todavía no hay corridas.</p>
      ) : (
        <DataTable className="mt-3" tableClassName="min-w-[720px]">
          <DataTableHead>
            <DataTableTh>Período</DataTableTh>
            <DataTableTh>Alcance</DataTableTh>
            <DataTableTh>Estado</DataTableTh>
            <DataTableTh />
          </DataTableHead>
          <tbody>
            {nominas.map((nomina) => (
              <DataTableRow key={nomina.id} onClick={() => router.push(`/admin/rrhh/nomina/${nomina.id}`)}>
                <DataTableCell>
                  {labelOfList(NOMINA_TIPOS_PERIODO, nomina.tipoPeriodo)} · {formatDayKey(nomina.fechaInicio)} – {formatDayKey(nomina.fechaFin)}
                </DataTableCell>
                <DataTableCell>{nomina.alcance}</DataTableCell>
                <DataTableCell>{nomina.estado === "cerrada" ? "Cerrada" : "Borrador"}</DataTableCell>
                <DataTableCell>
                  <span className="text-sm font-bold" style={{ color: brand.green }}>
                    Abrir
                  </span>
                </DataTableCell>
              </DataTableRow>
            ))}
          </tbody>
        </DataTable>
      )}
    </div>
  );
}

export function AdminNominaReview({ nominaId }: { nominaId: string }) {
  const router = useRouter();
  const [nomina, setNomina] = useState<Nomina | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    const response = await fetch(`/api/admin/rrhh/nominas/${nominaId}`, { credentials: "include" });
    if (response.status === 401) {
      router.replace("/admin/login");
      return;
    }
    const body = (await response.json().catch(() => null)) as { nomina?: Nomina; error?: string } | null;
    if (!response.ok || !body?.nomina) {
      throw new Error(body?.error || "No pudimos cargar la nómina");
    }
    setNomina(body.nomina);
  }, [nominaId, router]);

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
          setError(loadError instanceof Error ? loadError.message : "Error al cargar");
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [load]);

  function patchLinea(id: string, field: keyof NominaLinea, value: string) {
    setNomina((current) => {
      if (!current) {
        return current;
      }
      return {
        ...current,
        lineas: current.lineas.map((linea) => (linea.id === id ? { ...linea, [field]: toMoney(value) } : linea)),
      };
    });
  }

  async function guardarAjustes() {
    if (!nomina) {
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const response = await fetch(`/api/admin/rrhh/nominas/${nomina.id}`, {
        method: "PATCH",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          fechaPago: nomina.fechaPago,
          lineas: nomina.lineas.map((linea) => ({
            id: linea.id,
            salarioBasePeriodo: linea.salarioBasePeriodo,
            horasExtras: linea.horasExtras,
            feriados: linea.feriados,
            bonos: linea.bonos,
            otrosIngresos: linea.otrosIngresos,
            adelantos: linea.adelantos,
            prestamos: linea.prestamos,
            otrosDescuentos: linea.otrosDescuentos,
            afpEmpleado: linea.afpEmpleado,
            sfsEmpleado: linea.sfsEmpleado,
            isr: linea.isr,
            afpPatronal: linea.afpPatronal,
            sfsPatronal: linea.sfsPatronal,
            srlPatronal: linea.srlPatronal,
            infotepPatronal: linea.infotepPatronal,
            recalcular: true,
          })),
        }),
      });
      const body = (await response.json().catch(() => null)) as { nomina?: Nomina; error?: string } | null;
      if (!response.ok || !body?.nomina) {
        throw new Error(body?.error || "No pudimos guardar");
      }
      setNomina(body.nomina);
    } catch (saveError) {
      setError(saveError instanceof Error ? saveError.message : "No pudimos guardar");
    } finally {
      setSaving(false);
    }
  }

  async function cerrar() {
    if (!nomina || !window.confirm("¿Confirmar y guardar esta nómina? Los montos quedan congelados.")) {
      return;
    }
    await guardarAjustes();
    const response = await fetch(`/api/admin/rrhh/nominas/${nomina.id}/cerrar`, { method: "POST", credentials: "include" });
    const body = (await response.json().catch(() => null)) as { nomina?: Nomina; error?: string } | null;
    if (!response.ok || !body?.nomina) {
      setError(body?.error || "No pudimos cerrar");
      return;
    }
    setNomina(body.nomina);
  }

  if (!nomina) {
    return (
      <div className="mx-auto max-w-6xl">
        {error ? (
          <p className="rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
            {error}
          </p>
        ) : (
          <div className="h-48 animate-pulse rounded-lg bg-gray-100" />
        )}
      </div>
    );
  }

  const totalNeto = nomina.lineas.reduce((sum, linea) => sum + linea.neto, 0);
  const totalCosto = nomina.lineas.reduce((sum, linea) => sum + linea.costoEmpresa, 0);
  const locked = nomina.estado === "cerrada";

  return (
    <div className="mx-auto max-w-[1200px]">
      <Link href="/admin/rrhh/nomina/nueva" className="text-sm font-bold" style={{ color: brand.green }}>
        ← Períodos
      </Link>
      <div className="mt-2 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="font-display text-2xl font-bold">
            {labelOfList(NOMINA_TIPOS_PERIODO, nomina.tipoPeriodo)} · {formatDayKey(nomina.fechaInicio)} – {formatDayKey(nomina.fechaFin)}
          </h1>
          <p className="mt-1 text-sm text-brand-muted">
            {locked ? "Cerrada (snapshot inmutable)" : "Borrador: edita ingresos y deducciones; el neto se recalcula al guardar"}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {!locked ? (
            <>
              <button
                type="button"
                disabled={saving}
                onClick={() => void guardarAjustes()}
                className="rounded-full border border-[#E5E7EB] px-4 text-sm font-bold"
                style={{ minHeight: 44 }}
              >
                Recalcular neto
              </button>
              <button
                type="button"
                onClick={() => void cerrar()}
                className="rounded-full px-4 text-sm font-bold text-white"
                style={{ minHeight: 44, backgroundColor: brand.green }}
              >
                Confirmar y guardar nómina
              </button>
            </>
          ) : null}
        </div>
      </div>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        <MoneyCard label="Neto a pagar" value={totalNeto} />
        <MoneyCard label="Costo empresa (con aportes)" value={totalCosto} />
        <label className={adminLabelClass}>
          Fecha de pago
          <AdminInput
            type="date"
            disabled={locked}
            value={nomina.fechaPago ?? ""}
            onChange={(event) => setNomina((current) => (current ? { ...current, fechaPago: event.target.value } : current))}
          />
        </label>
      </div>

      {error ? (
        <p className="mt-4 rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error}
        </p>
      ) : null}

      <DataTable className="mt-5" tableClassName="min-w-[1400px]">
        <DataTableHead>
          <DataTableTh>Empleado</DataTableTh>
          <DataTableTh numeric>Base</DataTableTh>
          <DataTableTh numeric>Extras</DataTableTh>
          <DataTableTh numeric>Feriados</DataTableTh>
          <DataTableTh numeric>Bonos</DataTableTh>
          <DataTableTh numeric>Otros ing.</DataTableTh>
          <DataTableTh numeric>AFP</DataTableTh>
          <DataTableTh numeric>SFS</DataTableTh>
          <DataTableTh numeric>ISR</DataTableTh>
          <DataTableTh numeric>Adelantos</DataTableTh>
          <DataTableTh numeric>Préstamos</DataTableTh>
          <DataTableTh numeric>Otros desc.</DataTableTh>
          <DataTableTh numeric>Neto</DataTableTh>
          <DataTableTh numeric>Patrono</DataTableTh>
          <DataTableTh />
        </DataTableHead>
        <tbody>
          {nomina.lineas.map((linea) => (
            <DataTableRow key={linea.id}>
              <DataTableCell>
                <p className="font-semibold">{linea.nombreCompleto}</p>
                <p className="text-xs text-brand-muted">{linea.cedula || "—"}</p>
              </DataTableCell>
              <MoneyCell locked={locked} value={linea.salarioBasePeriodo} onChange={(value) => patchLinea(linea.id, "salarioBasePeriodo", value)} />
              <MoneyCell locked={locked} value={linea.horasExtras} onChange={(value) => patchLinea(linea.id, "horasExtras", value)} />
              <MoneyCell locked={locked} value={linea.feriados} onChange={(value) => patchLinea(linea.id, "feriados", value)} />
              <MoneyCell locked={locked} value={linea.bonos} onChange={(value) => patchLinea(linea.id, "bonos", value)} />
              <MoneyCell locked={locked} value={linea.otrosIngresos} onChange={(value) => patchLinea(linea.id, "otrosIngresos", value)} />
              <MoneyCell locked={locked} value={linea.afpEmpleado} onChange={(value) => patchLinea(linea.id, "afpEmpleado", value)} />
              <MoneyCell locked={locked} value={linea.sfsEmpleado} onChange={(value) => patchLinea(linea.id, "sfsEmpleado", value)} />
              <MoneyCell locked={locked} value={linea.isr} onChange={(value) => patchLinea(linea.id, "isr", value)} />
              <MoneyCell locked={locked} value={linea.adelantos} onChange={(value) => patchLinea(linea.id, "adelantos", value)} />
              <MoneyCell locked={locked} value={linea.prestamos} onChange={(value) => patchLinea(linea.id, "prestamos", value)} />
              <MoneyCell locked={locked} value={linea.otrosDescuentos} onChange={(value) => patchLinea(linea.id, "otrosDescuentos", value)} />
              <DataTableCell numeric className="font-bold">
                {formatPrice(linea.neto)}
              </DataTableCell>
              <DataTableCell numeric>
                <span title={`AFP ${linea.afpPatronal} SFS ${linea.sfsPatronal} SRL ${linea.srlPatronal} INFOTEP ${linea.infotepPatronal}`}>
                  {formatPrice(linea.totalAportesPatronales)}
                </span>
              </DataTableCell>
              <DataTableCell>
                <Link href={`/admin/rrhh/nomina/${nomina.id}/recibo/${linea.id}`} className="text-sm font-bold" style={{ color: brand.green }}>
                  Recibo
                </Link>
              </DataTableCell>
            </DataTableRow>
          ))}
        </tbody>
      </DataTable>
    </div>
  );
}

function MoneyCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-2xl px-4 py-3" style={{ backgroundColor: "#F8FAF7" }}>
      <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">{label}</p>
      <p className="mt-1 text-lg font-bold tabular-nums">{formatPrice(value)}</p>
    </div>
  );
}

function MoneyCell({ locked, value, onChange }: { locked: boolean; value: number; onChange: (value: string) => void }) {
  return (
    <DataTableCell numeric>
      {locked ? (
        formatPrice(value)
      ) : (
        <input
          className="w-24 rounded-md border border-[#E5E7EB] px-2 py-1 text-right text-sm tabular-nums"
          type="number"
          min="0"
          step="0.01"
          value={Number.isFinite(value) ? value : 0}
          onChange={(event) => onChange(event.target.value)}
        />
      )}
    </DataTableCell>
  );
}
