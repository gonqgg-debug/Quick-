import { NextRequest, NextResponse } from "next/server";
import { agentRolFromRequest, requireAgentApi, requireAgentRol } from "@/lib/agent-auth";
import { leerJson, responderFicha } from "@/lib/agent-fichas-http";
import { crearContacto, listarContactos } from "@/lib/fichas";
import { FichaError } from "@/lib/fichas-shared";
import { isUuid } from "@/lib/facturas-shared";

export const dynamic = "force-dynamic";

type Params = { params: { id: string } };

export async function GET(request: NextRequest, { params }: Params) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  try {
    if (!isUuid(params.id)) {
      throw new FichaError("No encontramos ese proveedor", 404);
    }
    const rol = (await agentRolFromRequest(request)) ?? "lectura";
    return NextResponse.json({ contactos: await listarContactos(params.id, rol) });
  } catch (error) {
    return responderFicha(error, "No pudimos leer los contactos", "[agent] contactos");
  }
}

export async function POST(request: NextRequest, { params }: Params) {
  const rol = await requireAgentRol(request, ["rodrigo"]);
  if (rol instanceof NextResponse) {
    return rol;
  }
  try {
    const contacto = await crearContacto(params.id, await leerJson(request), rol);
    return NextResponse.json({ contacto }, { status: 201 });
  } catch (error) {
    return responderFicha(error, "No pudimos guardar el contacto", "[agent] contacto");
  }
}
