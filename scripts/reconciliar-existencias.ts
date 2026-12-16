import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { deltaConteoParaFijada, existenciaDeMovimientos, existenciaDesdeUltimoConteo } from "../lib/fichas-shared";

type FilaProducto = {
  id: string;
  nombre: string;
  ficha: string | null;
};

type FilaMovimiento = {
  id: string;
  producto_id: string;
  tipo: string;
  cantidad: string;
  cantidad_fijada: string | null;
  ocurrido_en: string | null;
  creado_en: string | null;
  idempotencia: string | null;
};

type Descuadre = {
  productoId: string;
  nombre: string;
  ficha: number | null;
  suma: number;
  desdeConteo: number;
  nMovimientos: number;
  conteos: Array<{ id: string; cantidad: number; delta: number; fijada: number; ocurridoEn: string }>;
};

const aplicar = process.argv.includes("--apply");

function num(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function sql(text: string, maxBuffer = 32 * 1024 * 1024): string {
  const url = process.env.SUPABASE_DB_URL;
  if (!url) {
    throw new Error("Falta SUPABASE_DB_URL");
  }
  const u = new URL(url);
  const ref = u.hostname.replace(/^db\./, "").split(".")[0];
  return execFileSync(
    "psql",
    [
      "-h",
      "aws-0-us-west-2.pooler.supabase.com",
      "-p",
      "5432",
      "-U",
      `postgres.${ref}`,
      "-d",
      "postgres",
      "-v",
      "ON_ERROR_STOP=1",
      "--no-psqlrc",
      "-A",
      "-t",
      "-c",
      text,
    ],
    {
      env: { ...process.env, PGPASSWORD: decodeURIComponent(u.password), PGCONNECT_TIMEOUT: "20" },
      encoding: "utf8",
      timeout: 120000,
      maxBuffer,
    }
  );
}

function filasJson<T>(query: string): T[] {
  const raw = sql(`select coalesce(json_agg(row_to_json(t)), '[]'::json) from (${query}) t;`).trim();
  return JSON.parse(raw || "[]") as T[];
}

function quoteUuid(id: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(id)) {
    throw new Error(`id inválido: ${id}`);
  }
  return `'${id}'`;
}

function quoteText(value: string): string {
  return `'${value.replace(/'/g, "''")}'`;
}

const productos = filasJson<FilaProducto>(`
  select p.id::text, p.nombre, p.existencia::text as ficha
  from products p
  where exists (select 1 from existencias_movimientos m where m.producto_id = p.id)
     or p.existencia is not null
`);

const movimientos = filasJson<FilaMovimiento>(`
  select id::text, producto_id::text, tipo, cantidad::text, cantidad_fijada::text,
         ocurrido_en::text, creado_en::text, idempotencia
  from existencias_movimientos
  order by producto_id, coalesce(ocurrido_en, creado_en), creado_en
`);

const porProducto = new Map<string, FilaMovimiento[]>();
for (const row of movimientos) {
  const lista = porProducto.get(row.producto_id) ?? [];
  lista.push(row);
  porProducto.set(row.producto_id, lista);
}

const descuadres: Descuadre[] = [];
for (const producto of productos) {
  const filas = porProducto.get(producto.id) ?? [];
  const libro = filas.map((row) => ({
    id: String(row.idempotencia ?? row.id),
    tipo: row.tipo,
    cantidad: num(row.cantidad) ?? 0,
    cantidadFijada: num(row.cantidad_fijada),
    ocurridoEn: String(row.ocurrido_en ?? row.creado_en ?? ""),
  }));
  const ficha = num(producto.ficha);
  const suma = existenciaDeMovimientos(libro.map((item) => item.cantidad));
  const desdeConteo = existenciaDesdeUltimoConteo(libro);
  const conteos = libro
    .filter((item) => item.tipo === "conteo" && item.cantidadFijada != null)
    .map((item) => {
      const delta = deltaConteoParaFijada(libro, { id: item.id, ocurridoEn: item.ocurridoEn, fijada: item.cantidadFijada ?? 0 });
      return { id: item.id, cantidad: item.cantidad, delta, fijada: item.cantidadFijada ?? 0, ocurridoEn: item.ocurridoEn };
    })
    .filter((item) => Math.abs(item.delta - item.cantidad) > 0.0005);
  const fichaVsSuma = ficha == null ? filas.length > 0 : Math.abs(ficha - suma) > 0.0005;
  const sumaVsConteo = Math.abs(suma - desdeConteo) > 0.0005;
  if (!fichaVsSuma && !sumaVsConteo && !conteos.length) {
    continue;
  }
  descuadres.push({
    productoId: producto.id,
    nombre: producto.nombre,
    ficha,
    suma,
    desdeConteo,
    nMovimientos: filas.length,
    conteos,
  });
}

descuadres.sort((a, b) => Math.abs(b.desdeConteo - (b.ficha ?? b.suma)) - Math.abs(a.desdeConteo - (a.ficha ?? a.suma)));

if (aplicar) {
  for (const item of descuadres) {
    for (const conteo of item.conteos) {
      sql(`
        update existencias_movimientos
        set cantidad = ${conteo.delta}
        where producto_id = ${quoteUuid(item.productoId)}
          and coalesce(idempotencia, id::text) = ${quoteText(conteo.id)}
      `);
    }
    const hay = (porProducto.get(item.productoId) ?? []).length > 0;
    if (hay) {
      sql(`
        update products
        set existencia = (
          select coalesce(sum(cantidad), 0) from existencias_movimientos where producto_id = ${quoteUuid(item.productoId)}
        )
        where id = ${quoteUuid(item.productoId)}
      `);
    } else {
      sql(`update products set existencia = null where id = ${quoteUuid(item.productoId)}`);
    }
  }
}

const citados = /presidente|kanel|erdinger|extra viejo|smirnoff/i;
const log = {
  cuando: new Date().toISOString(),
  modo: aplicar ? "apply" : "dry-run",
  nota: aplicar
    ? "Se actualizó la cantidad de conteos ya existentes (no se crearon filas) y products.existencia quedó en la suma del libro."
    : "No se escribió nada. --apply reajusta la cantidad de cada conteo para que absorba lo anterior y pone la ficha = suma.",
  productosConLibro: productos.length,
  descuadres: descuadres.length,
  fichaDistintaDeSuma: descuadres.filter((item) => item.ficha == null || Math.abs((item.ficha ?? 0) - item.suma) > 0.0005).length,
  sumaDistintaDelConteo: descuadres.filter((item) => Math.abs(item.suma - item.desdeConteo) > 0.0005).length,
  citados: descuadres.filter((item) => citados.test(item.nombre)).map((item) => ({
    nombre: item.nombre,
    ficha: item.ficha,
    suma: item.suma,
    desdeConteo: item.desdeConteo,
    nMovimientos: item.nMovimientos,
    conteosAReajustar: item.conteos.length,
  })),
  items: descuadres.map((item) => ({
    productoId: item.productoId,
    nombre: item.nombre,
    ficha: item.ficha,
    suma: item.suma,
    desdeConteo: item.desdeConteo,
    nMovimientos: item.nMovimientos,
    conteosAReajustar: item.conteos.length,
  })),
};

const salida = JSON.stringify(log, null, 2);
writeFileSync("/tmp/reconciliar-existencias.log", salida);
process.stdout.write(`${salida}\n`);
process.stdout.write(aplicar ? `aplicado: ${descuadres.length} productos\n` : "dry-run: no se escribió nada. Para aplicar: npx tsx scripts/reconciliar-existencias.ts --apply\n");
