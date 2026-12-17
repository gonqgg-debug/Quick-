import { AdminNominaReview } from "@/components/admin/AdminNomina";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Revisión de nómina | Administración",
};

export default function AdminNominaReviewPage({ params }: { params: { id: string } }) {
  return <AdminNominaReview nominaId={params.id} />;
}
