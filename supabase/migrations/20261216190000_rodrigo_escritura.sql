-- Escritura de Rodrigo: historial reversible, metas con pesos y días cerrados,
-- presupuestos, saldos, pedido mínimo separado, índices de /contexto.

create table if not exists public.agent_cambios (
  id uuid primary key default gen_random_uuid(),
  entidad text not null,
  entidad_id text not null,
  actor text not null,
  aprobado_por text,
  motivo text,
  campo text not null,
  antes jsonb,
  despues jsonb,
  revertido_en timestamptz,
  revertido_por text,
  creado_en timestamptz not null default now(),
  constraint agent_cambios_actor_check check (char_length(btrim(actor)) >= 1),
  constraint agent_cambios_campo_check check (char_length(btrim(campo)) >= 1)
);

create index if not exists idx_agent_cambios_entidad
  on public.agent_cambios (entidad, entidad_id, creado_en desc);

alter table public.metas_mensuales
  add column if not exists pesos_dia jsonb,
  add column if not exists dias_cerrados date[];

create table if not exists public.presupuestos (
  id uuid primary key default gen_random_uuid(),
  mes date not null,
  categoria text not null,
  cuenta text,
  monto numeric(14, 2) not null,
  notas text,
  creado_por text not null,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint presupuestos_monto_check check (monto >= 0),
  constraint presupuestos_categoria_check check (char_length(btrim(categoria)) >= 1)
);

create unique index if not exists idx_presupuestos_mes_categoria_cuenta
  on public.presupuestos (mes, lower(btrim(categoria)), coalesce(lower(btrim(cuenta)), ''));

alter table public.proveedores
  add column if not exists pedido_minimo_monto numeric(14, 2),
  add column if not exists pedido_minimo_cajas numeric(14, 3);

update public.proveedores
set pedido_minimo_monto = pedido_minimo
where pedido_minimo_monto is null and pedido_minimo is not null;

do $$
begin
  if to_regclass('public.caja_turnos') is not null then
    alter table public.caja_turnos add column if not exists cajero text;
    alter table public.caja_turnos add column if not exists anulado boolean not null default false;
    alter table public.caja_turnos add column if not exists anulado_en timestamptz;
    alter table public.caja_turnos add column if not exists anulado_por text;
    alter table public.caja_turnos add column if not exists anulado_motivo text;
  end if;
  if to_regclass('public.caja_ledger') is not null then
    alter table public.caja_ledger add column if not exists compra_id uuid;
    alter table public.caja_ledger add column if not exists caja_contraparte text;
  end if;
  if to_regclass('public.caja_parametros') is not null then
    alter table public.caja_parametros add column if not exists saldo_inicial_banco_dop numeric(14, 2) not null default 0;
    alter table public.caja_parametros add column if not exists saldo_inicial_disashop_dop numeric(14, 2) not null default 0;
  end if;
end $$;

create table if not exists public.caja_ajustes (
  id uuid primary key default gen_random_uuid(),
  cuenta text not null,
  fecha date not null,
  monto numeric(14, 2) not null,
  motivo text not null,
  actor text not null,
  creado_en timestamptz not null default now(),
  constraint caja_ajustes_cuenta_check check (cuenta in ('caja_fuerte_dop', 'caja_fuerte_usd', 'caja_chica_dop', 'banco_dop', 'disashop_dop')),
  constraint caja_ajustes_motivo_check check (char_length(btrim(motivo)) >= 3)
);

create table if not exists public.operacion_usuarios (
  id uuid primary key default gen_random_uuid(),
  nombre text not null,
  rol text not null,
  activo boolean not null default true,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint operacion_usuarios_nombre_check check (char_length(btrim(nombre)) >= 1),
  constraint operacion_usuarios_rol_check check (rol in ('admin', 'cajero', 'bodega', 'supervisor'))
);

create table if not exists public.tiendas (
  id uuid primary key default gen_random_uuid(),
  clave text not null,
  nombre text not null,
  activa boolean not null default true,
  notas text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint tiendas_clave_check check (char_length(btrim(clave)) >= 1)
);

create unique index if not exists idx_tiendas_clave on public.tiendas (lower(clave));

insert into public.tiendas (clave, nombre, activa)
select 'quick', 'Quick!', true
where not exists (select 1 from public.tiendas where lower(clave) = 'quick');

do $$
begin
  if to_regclass('public.hechos') is not null then
    execute 'create index if not exists idx_hechos_sujeto on public.hechos (sujeto_tipo, sujeto_id, ocurrido_en desc)';
    execute 'create index if not exists idx_hechos_proveedor on public.hechos (proveedor_id, ocurrido_en desc)';
  end if;
  if to_regclass('public.catalogo_alias') is not null then
    execute 'create index if not exists idx_catalogo_alias_prov_norm on public.catalogo_alias (proveedor_id, descripcion_norm)';
  end if;
  if to_regclass('public.proveedores') is not null then
    execute 'create index if not exists idx_proveedores_nombre_lower on public.proveedores (lower(nombre))';
  end if;
  if to_regclass('public.resumen_producto_dia') is not null then
    execute 'create index if not exists idx_resumen_producto_dia_prod_fecha on public.resumen_producto_dia (product_id, fecha)';
  end if;
end $$;

revoke all on table public.agent_cambios from anon, authenticated, public;
revoke all on table public.presupuestos from anon, authenticated, public;
revoke all on table public.caja_ajustes from anon, authenticated, public;
revoke all on table public.operacion_usuarios from anon, authenticated, public;
revoke all on table public.tiendas from anon, authenticated, public;
grant all on table public.agent_cambios to service_role;
grant all on table public.presupuestos to service_role;
grant all on table public.caja_ajustes to service_role;
grant all on table public.operacion_usuarios to service_role;
grant all on table public.tiendas to service_role;

alter table public.agent_cambios enable row level security;
alter table public.agent_cambios force row level security;
alter table public.presupuestos enable row level security;
alter table public.presupuestos force row level security;
alter table public.caja_ajustes enable row level security;
alter table public.caja_ajustes force row level security;
alter table public.operacion_usuarios enable row level security;
alter table public.operacion_usuarios force row level security;
alter table public.tiendas enable row level security;
alter table public.tiendas force row level security;

drop policy if exists "service_role_agent_cambios_all" on public.agent_cambios;
create policy "service_role_agent_cambios_all" on public.agent_cambios for all to service_role using (true) with check (true);
drop policy if exists "service_role_presupuestos_all" on public.presupuestos;
create policy "service_role_presupuestos_all" on public.presupuestos for all to service_role using (true) with check (true);
drop policy if exists "service_role_caja_ajustes_all" on public.caja_ajustes;
create policy "service_role_caja_ajustes_all" on public.caja_ajustes for all to service_role using (true) with check (true);
drop policy if exists "service_role_operacion_usuarios_all" on public.operacion_usuarios;
create policy "service_role_operacion_usuarios_all" on public.operacion_usuarios for all to service_role using (true) with check (true);
drop policy if exists "service_role_tiendas_all" on public.tiendas;
create policy "service_role_tiendas_all" on public.tiendas for all to service_role using (true) with check (true);
