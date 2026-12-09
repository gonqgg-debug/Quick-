-- Ficha de producto, relación producto-proveedor, contactos, existencias y pedidos de compra.
-- Solo agrega. No borra filas ni reescribe migraciones anteriores.
-- catalogo_alias sigue como índice de búsqueda; la relación producto_proveedor es la ficha que se edita.

alter table public.products
  add column if not exists contenido numeric(14, 3),
  add column if not exists unidad_contenido text,
  add column if not exists forma_venta text not null default 'unidad',
  add column if not exists notas text,
  add column if not exists minimo numeric(14, 3),
  add column if not exists maximo numeric(14, 3),
  add column if not exists punto_reorden numeric(14, 3),
  add column if not exists nivel_fuente text not null default 'manual',
  add column if not exists existencia numeric(14, 3),
  add column if not exists existencia_contada_en timestamptz;

alter table public.products drop constraint if exists products_unidad_contenido_check;
alter table public.products
  add constraint products_unidad_contenido_check
  check (unidad_contenido is null or unidad_contenido in ('ml', 'L', 'g', 'kg', 'oz', 'lb', 'unidades'));

alter table public.products drop constraint if exists products_contenido_par_check;
alter table public.products
  add constraint products_contenido_par_check
  check (
    (contenido is null and unidad_contenido is null)
    or (contenido > 0 and unidad_contenido is not null)
  );

alter table public.products drop constraint if exists products_forma_venta_check;
alter table public.products
  add constraint products_forma_venta_check
  check (forma_venta in ('unidad', 'peso', 'granel'));

alter table public.products drop constraint if exists products_nivel_fuente_check;
alter table public.products
  add constraint products_nivel_fuente_check
  check (nivel_fuente in ('manual', 'calculado'));

alter table public.products drop constraint if exists products_niveles_check;
alter table public.products
  add constraint products_niveles_check
  check (
    (minimo is null or minimo >= 0)
    and (maximo is null or maximo >= 0)
    and (punto_reorden is null or punto_reorden >= 0)
    and (minimo is null or maximo is null or maximo >= minimo)
  );

alter table public.producto_presentaciones
  add column if not exists codigo_barras text,
  add column if not exists fuente text,
  add column if not exists confirmado_en timestamptz,
  add column if not exists es_presentacion_compra boolean not null default false;

alter table public.producto_presentaciones drop constraint if exists producto_presentaciones_fuente_check;
alter table public.producto_presentaciones
  add constraint producto_presentaciones_fuente_check
  check (fuente is null or fuente in ('conteo', 'factura', 'proveedor', 'persona'));

create table if not exists public.producto_codigos_barras (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.products (id) on delete cascade,
  codigo text not null,
  tipo text not null,
  presentacion_id uuid references public.producto_presentaciones (id) on delete set null,
  created_at timestamptz not null default now(),
  constraint producto_codigos_barras_tipo_check check (tipo in ('unidad', 'empaque', 'caja')),
  constraint producto_codigos_barras_codigo_check check (char_length(btrim(codigo)) >= 4)
);

create unique index if not exists idx_producto_codigos_barras_codigo
  on public.producto_codigos_barras (codigo);

create index if not exists idx_producto_codigos_barras_producto
  on public.producto_codigos_barras (producto_id);

create table if not exists public.producto_fotos (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.products (id) on delete cascade,
  tipo text not null,
  fecha date not null,
  sha256 text not null,
  mime text not null,
  nombre text,
  storage_path text not null,
  created_at timestamptz not null default now(),
  constraint producto_fotos_tipo_check check (tipo in ('frente', 'codigo', 'empaque', 'estante')),
  constraint producto_fotos_sha_check check (char_length(sha256) = 64)
);

create unique index if not exists idx_producto_fotos_sha
  on public.producto_fotos (producto_id, sha256);

create table if not exists public.producto_proveedor (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.products (id) on delete cascade,
  proveedor_id uuid not null references public.proveedores (id) on delete cascade,
  principal boolean not null default false,
  codigo_proveedor text,
  descripciones_factura text[] not null default '{}',
  presentacion_compra_id uuid references public.producto_presentaciones (id) on delete set null,
  ultimo_costo numeric(14, 4),
  ultima_compra_en timestamptz,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (producto_id, proveedor_id),
  constraint producto_proveedor_costo_check check (ultimo_costo is null or ultimo_costo >= 0)
);

create unique index if not exists idx_producto_proveedor_un_principal
  on public.producto_proveedor (producto_id)
  where principal is true;

create index if not exists idx_producto_proveedor_proveedor
  on public.producto_proveedor (proveedor_id);

create index if not exists idx_producto_proveedor_codigo
  on public.producto_proveedor (proveedor_id, codigo_proveedor)
  where codigo_proveedor is not null;

drop trigger if exists producto_proveedor_set_updated_at on public.producto_proveedor;
create trigger producto_proveedor_set_updated_at
before update on public.producto_proveedor
for each row
execute function public.set_updated_at();

-- Los alias ya aprendidos pasan a la relación. catalogo_alias no se vacía.
insert into public.producto_proveedor (producto_id, proveedor_id, descripciones_factura)
select producto_id, proveedor_id, array_agg(distinct descripcion_norm)
from public.catalogo_alias
where proveedor_id is not null
group by producto_id, proveedor_id
on conflict (producto_id, proveedor_id) do update
set descripciones_factura = (
  select coalesce(array_agg(distinct descripcion), '{}')
  from unnest(public.producto_proveedor.descripciones_factura || excluded.descripciones_factura) as descripcion
);

alter table public.proveedores
  add column if not exists dias_pedido text[] not null default '{}',
  add column if not exists dias_entrega text[] not null default '{}',
  add column if not exists lead_time_dias integer,
  add column if not exists frecuencia_dias integer,
  add column if not exists canal_pedido text,
  add column if not exists pedido_minimo numeric(14, 2),
  add column if not exists entrega_factura_consolidada boolean not null default false;

alter table public.proveedores drop constraint if exists proveedores_dias_pedido_check;
alter table public.proveedores
  add constraint proveedores_dias_pedido_check
  check (dias_pedido <@ array['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']::text[]);

alter table public.proveedores drop constraint if exists proveedores_dias_entrega_check;
alter table public.proveedores
  add constraint proveedores_dias_entrega_check
  check (dias_entrega <@ array['lunes', 'martes', 'miercoles', 'jueves', 'viernes', 'sabado', 'domingo']::text[]);

alter table public.proveedores drop constraint if exists proveedores_lead_time_check;
alter table public.proveedores
  add constraint proveedores_lead_time_check
  check (lead_time_dias is null or lead_time_dias >= 0);

alter table public.proveedores drop constraint if exists proveedores_frecuencia_check;
alter table public.proveedores
  add constraint proveedores_frecuencia_check
  check (frecuencia_dias is null or frecuencia_dias > 0);

alter table public.proveedores drop constraint if exists proveedores_canal_pedido_check;
alter table public.proveedores
  add constraint proveedores_canal_pedido_check
  check (canal_pedido is null or canal_pedido in ('whatsapp', 'visita', 'llamada', 'portal'));

alter table public.proveedores drop constraint if exists proveedores_pedido_minimo_check;
alter table public.proveedores
  add constraint proveedores_pedido_minimo_check
  check (pedido_minimo is null or pedido_minimo >= 0);

create table if not exists public.proveedor_contactos (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores (id) on delete cascade,
  nombre text not null,
  telefono text,
  whatsapp text,
  rol text,
  lineas_marcas text,
  principal boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint proveedor_contactos_nombre_check check (char_length(btrim(nombre)) >= 1),
  constraint proveedor_contactos_rol_check check (rol is null or rol in ('vendedor', 'supervisor', 'cobros', 'despacho'))
);

create unique index if not exists idx_proveedor_contactos_un_principal
  on public.proveedor_contactos (proveedor_id)
  where principal is true;

create index if not exists idx_proveedor_contactos_proveedor
  on public.proveedor_contactos (proveedor_id);

drop trigger if exists proveedor_contactos_set_updated_at on public.proveedor_contactos;
create trigger proveedor_contactos_set_updated_at
before update on public.proveedor_contactos
for each row
execute function public.set_updated_at();

create table if not exists public.ficha_cambios (
  id bigserial primary key,
  entidad text not null,
  entidad_id text not null,
  actor text not null,
  campo text not null,
  antes jsonb,
  despues jsonb,
  creado_en timestamptz not null default now(),
  constraint ficha_cambios_entidad_check check (entidad in ('producto', 'proveedor', 'presentacion', 'producto_proveedor', 'inventario')),
  constraint ficha_cambios_actor_check check (char_length(btrim(actor)) >= 1),
  constraint ficha_cambios_campo_check check (char_length(btrim(campo)) >= 1)
);

create index if not exists idx_ficha_cambios_entidad
  on public.ficha_cambios (entidad, entidad_id, creado_en desc);

-- Libro de existencias en unidades de venta. No reemplaza inventario_movimientos ni inventario_conteos.
create table if not exists public.existencias_movimientos (
  id uuid primary key default gen_random_uuid(),
  producto_id uuid not null references public.products (id) on delete cascade,
  tipo text not null,
  cantidad numeric(14, 3) not null,
  cantidad_fijada numeric(14, 3),
  existencia_despues numeric(14, 3),
  ref_tipo text,
  ref_id text,
  grupo text,
  idempotencia text not null,
  actor text not null,
  notas text,
  creado_en timestamptz not null default now(),
  constraint existencias_movimientos_tipo_check check (
    tipo in ('conteo', 'ajuste', 'recepcion', 'venta', 'merma', 'consumo_interno', 'devolucion')
  ),
  constraint existencias_movimientos_idempotencia_check check (char_length(btrim(idempotencia)) >= 1),
  unique (idempotencia)
);

create index if not exists idx_existencias_movimientos_producto
  on public.existencias_movimientos (producto_id, creado_en desc);

create index if not exists idx_existencias_movimientos_grupo
  on public.existencias_movimientos (grupo)
  where grupo is not null;

create table if not exists public.inventario_sesiones (
  id uuid primary key default gen_random_uuid(),
  estado text not null default 'abierta',
  abierto_por text not null,
  abierto_en timestamptz not null default now(),
  cerrado_por text,
  cerrado_en timestamptz,
  notas text,
  constraint inventario_sesiones_estado_check check (estado in ('abierta', 'cerrada'))
);

create table if not exists public.inventario_sesion_lineas (
  id uuid primary key default gen_random_uuid(),
  sesion_id uuid not null references public.inventario_sesiones (id) on delete cascade,
  producto_id uuid not null references public.products (id) on delete cascade,
  ubicacion text not null,
  cantidad numeric(14, 3) not null,
  presentacion_id uuid references public.producto_presentaciones (id) on delete set null,
  cajas numeric(14, 3),
  sueltas numeric(14, 3),
  foto_id uuid references public.producto_fotos (id) on delete set null,
  contado_por text not null,
  created_at timestamptz not null default now(),
  constraint inventario_sesion_lineas_ubicacion_check check (ubicacion in ('almacen', 'gondola', 'nevera')),
  constraint inventario_sesion_lineas_cantidad_check check (cantidad >= 0),
  unique (sesion_id, producto_id, ubicacion)
);

create table if not exists public.pedidos_compra (
  id uuid primary key default gen_random_uuid(),
  proveedor_id uuid not null references public.proveedores (id) on delete restrict,
  fecha date not null,
  estado text not null default 'borrador',
  creado_por text not null,
  aprobado_por text,
  aprobado_en timestamptz,
  notas text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pedidos_compra_estado_check check (estado in ('borrador', 'aprobado', 'enviado', 'recibido'))
);

create index if not exists idx_pedidos_compra_proveedor
  on public.pedidos_compra (proveedor_id, fecha desc);

drop trigger if exists pedidos_compra_set_updated_at on public.pedidos_compra;
create trigger pedidos_compra_set_updated_at
before update on public.pedidos_compra
for each row
execute function public.set_updated_at();

create table if not exists public.pedido_compra_lineas (
  id uuid primary key default gen_random_uuid(),
  pedido_id uuid not null references public.pedidos_compra (id) on delete cascade,
  producto_id uuid not null references public.products (id) on delete restrict,
  cajas numeric(14, 3),
  unidades numeric(14, 3) not null,
  ultimo_costo numeric(14, 4),
  velocidad_diaria numeric(14, 4),
  unique (pedido_id, producto_id),
  constraint pedido_compra_lineas_unidades_check check (unidades >= 0)
);

-- Las señales exactas nuevas se ligan directo, igual que el alias. No se guardan como propuesta.
-- El check de propuesta se amplía por si una señal queda en revisión.
alter table public.factura_lineas drop constraint if exists factura_lineas_propuesta_check;
alter table public.factura_lineas
  add constraint factura_lineas_propuesta_check
  check (
    (propuesta_producto_id is null and propuesta_confianza is null and propuesta_origen is null)
    or (
      propuesta_producto_id is not null
      and propuesta_confianza between 0 and 100
      and propuesta_origen in ('alias', 'barras', 'odoo', 'texto', 'agente', 'codigo_proveedor', 'caja')
      and (propuesta_origen <> 'agente' or char_length(btrim(coalesce(propuesta_razon, ''))) >= 3)
    )
  );

revoke all on table public.producto_codigos_barras from anon, authenticated, public;
revoke all on table public.producto_fotos from anon, authenticated, public;
revoke all on table public.producto_proveedor from anon, authenticated, public;
revoke all on table public.proveedor_contactos from anon, authenticated, public;
revoke all on table public.ficha_cambios from anon, authenticated, public;
revoke all on table public.existencias_movimientos from anon, authenticated, public;
revoke all on table public.inventario_sesiones from anon, authenticated, public;
revoke all on table public.inventario_sesion_lineas from anon, authenticated, public;
revoke all on table public.pedidos_compra from anon, authenticated, public;
revoke all on table public.pedido_compra_lineas from anon, authenticated, public;

grant all on table public.producto_codigos_barras to service_role;
grant all on table public.producto_fotos to service_role;
grant all on table public.producto_proveedor to service_role;
grant all on table public.proveedor_contactos to service_role;
grant all on table public.ficha_cambios to service_role;
grant all on table public.existencias_movimientos to service_role;
grant all on table public.inventario_sesiones to service_role;
grant all on table public.inventario_sesion_lineas to service_role;
grant all on table public.pedidos_compra to service_role;
grant all on table public.pedido_compra_lineas to service_role;
grant usage, select on sequence public.ficha_cambios_id_seq to service_role;

alter table public.producto_codigos_barras enable row level security;
alter table public.producto_codigos_barras force row level security;
alter table public.producto_fotos enable row level security;
alter table public.producto_fotos force row level security;
alter table public.producto_proveedor enable row level security;
alter table public.producto_proveedor force row level security;
alter table public.proveedor_contactos enable row level security;
alter table public.proveedor_contactos force row level security;
alter table public.ficha_cambios enable row level security;
alter table public.ficha_cambios force row level security;
alter table public.existencias_movimientos enable row level security;
alter table public.existencias_movimientos force row level security;
alter table public.inventario_sesiones enable row level security;
alter table public.inventario_sesiones force row level security;
alter table public.inventario_sesion_lineas enable row level security;
alter table public.inventario_sesion_lineas force row level security;
alter table public.pedidos_compra enable row level security;
alter table public.pedidos_compra force row level security;
alter table public.pedido_compra_lineas enable row level security;
alter table public.pedido_compra_lineas force row level security;

drop policy if exists "service_role_producto_codigos_barras_all" on public.producto_codigos_barras;
create policy "service_role_producto_codigos_barras_all" on public.producto_codigos_barras for all to service_role using (true) with check (true);
drop policy if exists "service_role_producto_fotos_all" on public.producto_fotos;
create policy "service_role_producto_fotos_all" on public.producto_fotos for all to service_role using (true) with check (true);
drop policy if exists "service_role_producto_proveedor_all" on public.producto_proveedor;
create policy "service_role_producto_proveedor_all" on public.producto_proveedor for all to service_role using (true) with check (true);
drop policy if exists "service_role_proveedor_contactos_all" on public.proveedor_contactos;
create policy "service_role_proveedor_contactos_all" on public.proveedor_contactos for all to service_role using (true) with check (true);
drop policy if exists "service_role_ficha_cambios_all" on public.ficha_cambios;
create policy "service_role_ficha_cambios_all" on public.ficha_cambios for all to service_role using (true) with check (true);
drop policy if exists "service_role_existencias_movimientos_all" on public.existencias_movimientos;
create policy "service_role_existencias_movimientos_all" on public.existencias_movimientos for all to service_role using (true) with check (true);
drop policy if exists "service_role_inventario_sesiones_all" on public.inventario_sesiones;
create policy "service_role_inventario_sesiones_all" on public.inventario_sesiones for all to service_role using (true) with check (true);
drop policy if exists "service_role_inventario_sesion_lineas_all" on public.inventario_sesion_lineas;
create policy "service_role_inventario_sesion_lineas_all" on public.inventario_sesion_lineas for all to service_role using (true) with check (true);
drop policy if exists "service_role_pedidos_compra_all" on public.pedidos_compra;
create policy "service_role_pedidos_compra_all" on public.pedidos_compra for all to service_role using (true) with check (true);
drop policy if exists "service_role_pedido_compra_lineas_all" on public.pedido_compra_lineas;
create policy "service_role_pedido_compra_lineas_all" on public.pedido_compra_lineas for all to service_role using (true) with check (true);
