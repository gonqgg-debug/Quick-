-- Catálogo externo de proveedores, archivos del proveedor y hechos/reglas de negocio.
-- Distinto del catálogo de la tienda (products) y de la tabla hechos (eventos de ligue/conteo).

create table if not exists public.catalogo_externo_proveedor (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores (id) on delete cascade,
  codigo_proveedor text,
  nombre text not null,
  presentacion text,
  nombre_norm text not null,
  presentacion_norm text not null default '',
  precio_lista numeric(14, 2),
  unidad text,
  producto_id uuid references public.products (id) on delete set null,
  archivo_fuente text,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint catalogo_externo_nombre_check check (char_length(btrim(nombre)) >= 1)
);

create unique index if not exists idx_catalogo_externo_codigo
  on public.catalogo_externo_proveedor (proveedor_id, codigo_proveedor)
  where codigo_proveedor is not null and btrim(codigo_proveedor) <> '';

create unique index if not exists idx_catalogo_externo_nombre
  on public.catalogo_externo_proveedor (proveedor_id, nombre_norm, presentacion_norm)
  where codigo_proveedor is null or btrim(codigo_proveedor) = '';

create index if not exists idx_catalogo_externo_proveedor
  on public.catalogo_externo_proveedor (proveedor_id, nombre_norm);

create index if not exists idx_catalogo_externo_producto
  on public.catalogo_externo_proveedor (producto_id)
  where producto_id is not null;

create table if not exists public.archivos_proveedor (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores (id) on delete cascade,
  filename text not null,
  mime text not null,
  storage_path text not null,
  tipo text not null,
  nota text,
  actor text not null,
  creado_en timestamptz not null default now(),
  constraint archivos_proveedor_tipo_check check (tipo in ('pdf', 'imagen', 'audio'))
);

create index if not exists idx_archivos_proveedor
  on public.archivos_proveedor (proveedor_id, creado_en desc);

create table if not exists public.hechos_negocio (
  id uuid primary key default gen_random_uuid(),
  sujeto_tipo text not null,
  sujeto_id uuid,
  texto text not null,
  actor text not null,
  activo boolean not null default true,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint hechos_negocio_sujeto_tipo_check check (sujeto_tipo in ('producto', 'proveedor', 'general')),
  constraint hechos_negocio_texto_check check (char_length(btrim(texto)) >= 3),
  constraint hechos_negocio_sujeto_check check (
    (sujeto_tipo = 'general' and sujeto_id is null)
    or (sujeto_tipo <> 'general' and sujeto_id is not null)
  )
);

create index if not exists idx_hechos_negocio_sujeto
  on public.hechos_negocio (sujeto_tipo, sujeto_id, activo)
  where activo = true;

revoke all on table public.catalogo_externo_proveedor from anon, authenticated, public;
revoke all on table public.archivos_proveedor from anon, authenticated, public;
revoke all on table public.hechos_negocio from anon, authenticated, public;

grant all on table public.catalogo_externo_proveedor to service_role;
grant all on table public.archivos_proveedor to service_role;
grant all on table public.hechos_negocio to service_role;

alter table public.catalogo_externo_proveedor enable row level security;
alter table public.catalogo_externo_proveedor force row level security;
alter table public.archivos_proveedor enable row level security;
alter table public.archivos_proveedor force row level security;
alter table public.hechos_negocio enable row level security;
alter table public.hechos_negocio force row level security;

drop policy if exists "service_role_catalogo_externo_all" on public.catalogo_externo_proveedor;
create policy "service_role_catalogo_externo_all" on public.catalogo_externo_proveedor for all to service_role using (true) with check (true);
drop policy if exists "service_role_archivos_proveedor_all" on public.archivos_proveedor;
create policy "service_role_archivos_proveedor_all" on public.archivos_proveedor for all to service_role using (true) with check (true);
drop policy if exists "service_role_hechos_negocio_all" on public.hechos_negocio;
create policy "service_role_hechos_negocio_all" on public.hechos_negocio for all to service_role using (true) with check (true);
