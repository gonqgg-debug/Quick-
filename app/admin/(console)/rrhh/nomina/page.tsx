import { Suspense } from "react";
import { AdminNominaLista } from "@/components/admin/AdminNomina";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Nómina | Administración",
  description: "Calcular y revisar nómina",
};

export default function AdminNominaPage() {
  return (
    <Suspense fallback={<div className="mx-auto max-w-5xl h-48 animate-pulse rounded-lg bg-gray-100" />}>
      <AdminNominaLista />
    </Suspense>
  );
}
