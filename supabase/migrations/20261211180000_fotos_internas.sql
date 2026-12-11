-- Fotos de referencia internas. No son la foto del catálogo (products.foto_url)
-- ni las fotos de la ficha (producto_fotos). No salen en la tienda.

create table if not exists public.producto_fotos_internas (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.products (id) on delete cascade,
  tipo text not null,
  fecha date not null,
  origen text not null,
  subido_por text not null,
  actor text not null,
  nota text,
  conteo_id uuid references public.inventario_sesiones (id) on delete set null,
  factura_id uuid references public.facturas (id) on delete set null,
  sha256 text not null,
  mime text not null,
  nombre text,
  storage_path text not null,
  creado_en timestamptz not null default now(),
  constraint producto_fotos_internas_tipo_check check (tipo in ('frente', 'barras', 'etiqueta', 'empaque', 'estante')),
  constraint producto_fotos_internas_origen_check check (origen in ('conteo', 'factura', 'recepcion')),
  constraint producto_fotos_internas_subido_por_check check (char_length(btrim(subido_por)) >= 1),
  constraint producto_fotos_internas_actor_check check (char_length(btrim(actor)) >= 1),
  constraint producto_fotos_internas_sha256_check check (char_length(sha256) = 64),
  constraint producto_fotos_internas_storage_check check (char_length(btrim(storage_path)) >= 1),
  unique (producto_id, sha256)
);

create index if not exists idx_producto_fotos_internas_producto
  on public.producto_fotos_internas (producto_id, fecha desc, creado_en desc);

create index if not exists idx_producto_fotos_internas_tipo
  on public.producto_fotos_internas (producto_id, tipo);

create index if not exists idx_producto_fotos_internas_conteo
  on public.producto_fotos_internas (conteo_id)
  where conteo_id is not null;

create index if not exists idx_producto_fotos_internas_factura
  on public.producto_fotos_internas (factura_id)
  where factura_id is not null;

revoke all on table public.producto_fotos_internas from anon, authenticated, public;
grant all on table public.producto_fotos_internas to service_role;

alter table public.producto_fotos_internas enable row level security;
alter table public.producto_fotos_internas force row level security;

drop policy if exists "service_role_producto_fotos_internas_all" on public.producto_fotos_internas;
create policy "service_role_producto_fotos_internas_all"
  on public.producto_fotos_internas
  for all
  to service_role
  using (true)
  with check (true);
