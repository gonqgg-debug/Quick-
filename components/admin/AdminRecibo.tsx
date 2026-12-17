"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { formatDayKey } from "@/lib/local-day";
import { formatPrice } from "@/lib/money";
import { NOMINA_TIPOS_PERIODO, labelOfList, type Nomina } from "@/lib/rrhh-shared";
import { brand } from "@/lib/theme";

export function AdminRecibo({ nominaId, lineaId }: { nominaId: string; lineaId: string }) {
  const router = useRouter();
  const [nomina, setNomina] = useState<Nomina | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const response = await fetch(`/api/admin/rrhh/nominas/${nominaId}`, { credentials: "include" });
      if (response.status === 401) {
        router.replace("/admin/login");
        return;
      }
      const body = (await response.json().catch(() => null)) as { nomina?: Nomina; error?: string } | null;
      if (!response.ok || !body?.nomina) {
        if (!cancelled) {
          setError(body?.error || "No pudimos cargar el recibo");
        }
        return;
      }
      if (!cancelled) {
        setNomina(body.nomina);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [nominaId, router]);

  const linea = nomina?.lineas.find((item) => item.id === lineaId) ?? null;

  if (error || (nomina && !linea)) {
    return (
      <div className="mx-auto max-w-2xl p-6">
        <p className="rounded-2xl px-4 py-3 text-sm" style={{ backgroundColor: "#FEE2E2", color: brand.error }}>
          {error || "No está esa línea en la nómina"}
        </p>
      </div>
    );
  }
  if (!nomina || !linea) {
    return <div className="mx-auto max-w-2xl h-64 animate-pulse rounded-lg bg-gray-100" />;
  }

  return (
    <div className="mx-auto max-w-2xl p-6 print:max-w-none print:p-0">
      <style>{`
        @media print {
          nav, .no-print, header, aside { display: none !important; }
          body { background: white !important; }
        }
      `}</style>
      <div className="no-print mb-4 flex items-center justify-between">
        <Link href={`/admin/rrhh/nomina/${nomina.id}`} className="text-sm font-bold" style={{ color: brand.green }}>
          ← Nómina
        </Link>
        <button
          type="button"
          onClick={() => window.print()}
          className="rounded-full px-4 text-sm font-bold text-white"
          style={{ minHeight: 44, backgroundColor: brand.green }}
        >
          Imprimir recibo
        </button>
      </div>

      <article className="rounded-lg border border-[#E5E7EB] bg-white p-8 print:border-0 print:p-0">
        <header className="border-b border-[#E5E7EB] pb-4">
          <p className="text-xs font-bold uppercase tracking-wide text-brand-muted">Volante de pago</p>
          <h1 className="font-display mt-1 text-2xl font-bold">{nomina.empresaRazonSocial}</h1>
          {nomina.empresaRnc ? <p className="text-sm text-brand-muted">RNC {nomina.empresaRnc}</p> : null}
          <p className="mt-2 text-sm">
            Período {labelOfList(NOMINA_TIPOS_PERIODO, nomina.tipoPeriodo)}: {formatDayKey(nomina.fechaInicio)} al {formatDayKey(nomina.fechaFin)}
          </p>
          <p className="text-sm">Fecha de pago: {nomina.fechaPago ? formatDayKey(nomina.fechaPago) : "—"}</p>
        </header>

        <section className="mt-4 grid grid-cols-2 gap-2 text-sm">
          <p>
            <span className="text-brand-muted">Empleado</span>
            <br />
            <strong>{linea.nombreCompleto}</strong>
          </p>
          <p>
            <span className="text-brand-muted">Cédula</span>
            <br />
            {linea.cedula || "—"}
          </p>
          <p>
            <span className="text-brand-muted">Cargo</span>
            <br />
            {linea.cargo || "—"}
          </p>
          <p>
            <span className="text-brand-muted">Fecha de ingreso</span>
            <br />
            {linea.fechaIngreso ? formatDayKey(linea.fechaIngreso) : "—"}
          </p>
        </section>

        <table className="mt-6 w-full text-sm">
          <thead>
            <tr className="border-b text-left text-xs uppercase tracking-wide text-brand-muted">
              <th className="py-2">Concepto</th>
              <th className="py-2 text-right">Ingresos</th>
              <th className="py-2 text-right">Deducciones</th>
            </tr>
          </thead>
          <tbody>
            <Fila label="Salario del período" ingreso={linea.salarioBasePeriodo} />
            <Fila label="Horas extras" ingreso={linea.horasExtras} />
            <Fila label="Días feriados / pago doble" ingreso={linea.feriados} />
            <Fila label="Bonos / comisiones" ingreso={linea.bonos} />
            <Fila label="Otros ingresos" ingreso={linea.otrosIngresos} />
            <Fila label="AFP empleado" deduccion={linea.afpEmpleado} />
            <Fila label="SFS empleado" deduccion={linea.sfsEmpleado} />
            <Fila label="ISR" deduccion={linea.isr} />
            <Fila label="Adelantos" deduccion={linea.adelantos} />
            <Fila label="Préstamos" deduccion={linea.prestamos} />
            <Fila label="Otros descuentos" deduccion={linea.otrosDescuentos} />
          </tbody>
          <tfoot>
            <tr className="border-t font-bold">
              <td className="py-3">Totales</td>
              <td className="py-3 text-right tabular-nums">{formatPrice(linea.totalIngresos)}</td>
              <td className="py-3 text-right tabular-nums">{formatPrice(linea.totalDeducciones)}</td>
            </tr>
            <tr className="text-lg">
              <td className="py-2">Neto a pagar</td>
              <td className="py-2 text-right tabular-nums" colSpan={2}>
                {formatPrice(linea.neto)}
              </td>
            </tr>
          </tfoot>
        </table>

        <p className="mt-4 text-xs text-brand-muted">
          Aportes patronales de referencia (no se descuentan al empleado): AFP {formatPrice(linea.afpPatronal)}, SFS{" "}
          {formatPrice(linea.sfsPatronal)}, SRL {formatPrice(linea.srlPatronal)}, INFOTEP {formatPrice(linea.infotepPatronal)}.
        </p>

        <div className="mt-16 grid grid-cols-2 gap-8 text-sm">
          <p className="border-t border-[#111] pt-2">Firma del empleador</p>
          <p className="border-t border-[#111] pt-2">Firma del empleado</p>
        </div>
      </article>
    </div>
  );
}

function Fila({ label, ingreso, deduccion }: { label: string; ingreso?: number; deduccion?: number }) {
  const ing = ingreso ?? 0;
  const ded = deduccion ?? 0;
  if (ing === 0 && ded === 0) {
    return null;
  }
  return (
    <tr className="border-b border-[#F1F5F9]">
      <td className="py-1.5">{label}</td>
      <td className="py-1.5 text-right tabular-nums">{ing ? formatPrice(ing) : ""}</td>
      <td className="py-1.5 text-right tabular-nums">{ded ? formatPrice(ded) : ""}</td>
    </tr>
  );
}
