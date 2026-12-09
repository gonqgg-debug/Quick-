import { NextRequest, NextResponse } from "next/server";
import { adminGreetingName, requireAdminApi } from "@/lib/admin-auth";
import {
  getAdminCatalogProduct,
  listAdminCatalogProductIds,
  listAdminCatalogProductMeta,
  listAdminCatalogProducts,
  parseCatalogProductFilters,
  resumenComercialProductos,
  updateAdminCatalogProduct,
} from "@/lib/admin-catalog-products";
import { FichaError } from "@/lib/fichas-shared";
import { actualizarFichaProducto } from "@/lib/fichas";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }

  try {
    const filters = parseCatalogProductFilters(request.nextUrl.searchParams);
    const params = request.nextUrl.searchParams;
    if (params.get("ids") === "1") {
      const ids = await listAdminCatalogProductIds(filters);
      return NextResponse.json({ ids, total: ids.length });
    }
    const parte = params.get("parte");
    if (parte === "meta") {
      return NextResponse.json(await listAdminCatalogProductMeta(filters));
    }
    if (parte === "comercial") {
      const ids = (params.get("ids") ?? "").split(",").map((id) => id.trim()).filter(Boolean);
      return NextResponse.json({ productos: await resumenComercialProductos(ids) });
    }
    const result = await listAdminCatalogProducts(filters, parte === "lista" ? { comercial: false, meta: false } : {});
    return NextResponse.json(result);
  } catch (error) {
    console.error("[admin] catalog products list", error);
    return NextResponse.json({ error: "No pudimos cargar los productos" }, { status: 500 });
  }
}

export async function PATCH(request: NextRequest) {
  const auth = await requireAdminApi();
  if (auth instanceof NextResponse) {
    return auth;
  }

  try {
    const body = (await request.json()) as Record<string, unknown>;
    if (typeof body.id !== "string" || !body.id) {
      return NextResponse.json({ error: "Falta el producto" }, { status: 400 });
    }
    const clasicos = ["nombre", "descripcion", "marca", "categoria", "precio", "costo", "tasaItbis", "activo"] as const;
    const ficha = ["codigoOdoo", "codigoBarras", "contenido", "unidadContenido", "formaVenta", "notas", "minimo", "maximo", "puntoReorden", "fuenteNivel", "fuente", "codigosBarras"] as const;
    if (clasicos.some((key) => key in body)) {
      await updateAdminCatalogProduct({
        id: body.id,
        nombre: body.nombre,
        descripcion: body.descripcion,
        marca: body.marca,
        categoria: body.categoria,
        precio: body.precio,
        costo: body.costo,
        tasaItbis: body.tasaItbis,
        activo: body.activo,
      });
    }
    const fichaBody: Record<string, unknown> = {};
    for (const key of ficha) {
      if (key in body) {
        fichaBody[key] = body[key];
      }
    }
    if (Object.keys(fichaBody).length > 0) {
      await actualizarFichaProducto(body.id, fichaBody, adminGreetingName(auth));
    }
    if (!clasicos.some((key) => key in body) && Object.keys(fichaBody).length === 0) {
      return NextResponse.json({ error: "Nada que actualizar" }, { status: 400 });
    }
    const detalle = await getAdminCatalogProduct(body.id);
    if (!detalle) {
      return NextResponse.json({ error: "No encontramos el producto" }, { status: 404 });
    }
    return NextResponse.json({ product: detalle.product, detalle });
  } catch (error) {
    if (error instanceof FichaError) {
      return NextResponse.json({ error: error.message }, { status: error.status });
    }
    const message = error instanceof Error ? error.message : "No pudimos guardar";
    console.error("[admin] catalog product update", error);
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
