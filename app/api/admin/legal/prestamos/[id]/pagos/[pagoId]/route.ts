import { NextRequest, NextResponse } from "next/server";
import { requireAdminApi } from "@/lib/admin-auth";
import { loadPagoArchivo } from "@/lib/legal";
import { rrhhFailure } from "@/lib/rrhh";

export const dynamic = "force-dynamic";

export async function GET(_request: NextRequest, { params }: { params: { id: string; pagoId: string } }) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }
  try {
    const file = await loadPagoArchivo(params.id, params.pagoId);
    if (!file) {
      return NextResponse.json({ error: "Este pago no tiene comprobante" }, { status: 404 });
    }
    return new NextResponse(Buffer.from(file.bytes), {
      headers: {
        "Content-Type": file.mime,
        "Content-Disposition": `inline; filename="${file.filename.replace(/"/g, "")}"`,
        "Cache-Control": "private, no-store",
      },
    });
  } catch (error) {
    const failure = rrhhFailure(error, "No pudimos abrir el comprobante");
    return NextResponse.json({ error: failure.error }, { status: failure.status });
  }
}
