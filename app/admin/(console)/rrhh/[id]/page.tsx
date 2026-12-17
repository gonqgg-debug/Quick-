import { AdminEmpleado } from "@/components/admin/AdminEmpleado";

export const dynamic = "force-dynamic";

export const metadata = {
  title: "Expediente | RRHH",
  description: "Perfil individual del empleado",
};

export default function AdminEmpleadoPage({ params }: { params: { id: string } }) {
  return <AdminEmpleado empleadoId={params.id} />;
}
