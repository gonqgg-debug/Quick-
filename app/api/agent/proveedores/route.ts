import { NextRequest, NextResponse } from "next/server";
import { agentRolFromRequest, requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { createProveedor, listProveedoresAgente, parseProveedorInput, type ProveedorBody } from "@/lib/admin-compras";
import { adjuntarFichaProveedores } from "@/lib/fichas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    const rol = (await agentRolFromRequest(request)) ?? "lectura";
    const proveedores = await adjuntarFichaProveedores(await listProveedoresAgente(request.nextUrl.searchParams.get("q") ?? ""), rol);
    return NextResponse.json({ proveedores });
  } catch (error) {
    console.error("[agent] proveedores", error);
    return NextResponse.json({ error: "No pudimos leer los proveedores" }, { status: 500 });
  }
}

export async function POST(request: NextRequest) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  let body: ProveedorBody;
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "El cuerpo no es un JSON válido." }, { status: 400 });
  }
  const parsed = parseProveedorInput(body);
  if (!parsed.ok) {
    return NextResponse.json({ error: parsed.message }, { status: 400 });
  }
  try {
    const proveedor = await createProveedor(parsed.data);
    return NextResponse.json({ proveedor }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "No pudimos guardar el proveedor";
    console.error("[agent] proveedores create", error);
    const status = message.includes("Ya existe") ? 409 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
