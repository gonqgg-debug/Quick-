import { AdminRecibo } from "@/components/admin/AdminRecibo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Recibo de sueldo | Administración",
};

export default function AdminReciboPage({ params }: { params: { id: string; lineaId: string } }) {
  return <AdminRecibo nominaId={params.id} lineaId={params.lineaId} />;
}
