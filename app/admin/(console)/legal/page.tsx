import { AdminLegal } from "@/components/admin/AdminLegal";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Documentos legales y préstamos | Administración",
  description: "Bóveda de contratos y obligaciones vigentes",
};

export default function AdminLegalPage() {
  return <AdminLegal />;
}
