import { AdminProveedorCatalogo } from "@/components/admin/AdminProveedorCatalogo";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Catálogo del proveedor | Administración",
  description: "Catálogo externo y archivos del proveedor",
};

export default function AdminProveedorCatalogoPage({ params }: { params: { id: string } }) {
  return <AdminProveedorCatalogo proveedorId={params.id} />;
}
