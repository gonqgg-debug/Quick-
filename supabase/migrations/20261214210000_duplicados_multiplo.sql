-- Alias de código de Odoo para que una fusión no corte la carga de ventas.
-- El producto fusionado queda inactivo y apunta a quien lo absorbió.
-- multiplo_pedido es la caja, editable a mano en la ficha.

alter table public.products
  add column if not exists multiplo_pedido numeric(14, 3);

alter table public.products drop constraint if exists products_multiplo_pedido_check;
alter table public.products
  add constraint products_multiplo_pedido_check
  check (multiplo_pedido is null or multiplo_pedido > 0);

alter table public.products
  add column if not exists fusionado_en uuid references public.products (id) on delete set null;

create index if not exists idx_products_fusionado_en
  on public.products (fusionado_en)
  where fusionado_en is not null;

create table if not exists public.producto_codigos_odoo (
  codigo text primary key,
  producto_id uuid not null references public.products (id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint producto_codigos_odoo_codigo_check check (char_length(btrim(codigo)) >= 1)
);

create index if not exists idx_producto_codigos_odoo_producto
  on public.producto_codigos_odoo (producto_id);

revoke all on table public.producto_codigos_odoo from anon, authenticated, public;
grant all on table public.producto_codigos_odoo to service_role;

alter table public.producto_codigos_odoo enable row level security;
alter table public.producto_codigos_odoo force row level security;

drop policy if exists "service_role_producto_codigos_odoo_all" on public.producto_codigos_odoo;
create policy "service_role_producto_codigos_odoo_all"
  on public.producto_codigos_odoo
  for all
  to service_role
  using (true)
  with check (true);

-- Si el código ya no está en products.codigo_odoo, la línea de venta usa el alias.
create or replace function public.trg_pos_linea_alias_odoo()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  destino uuid;
begin
  if new.product_id is not null then
    select fusionado_en into destino
    from public.products
    where id = new.product_id
      and fusionado_en is not null;
    if destino is not null then
      new.product_id := destino;
      new.match_estado := 'match';
      return new;
    end if;
    if new.match_estado = 'match' then
      return new;
    end if;
  end if;

  if new.codigo_odoo is null or btrim(new.codigo_odoo) = '' then
    return new;
  end if;

  select producto_id into destino
  from public.producto_codigos_odoo
  where codigo = new.codigo_odoo;
  if destino is not null then
    new.product_id := destino;
    new.match_estado := 'match';
  end if;
  return new;
end;
$$;

drop trigger if exists pos_orden_lineas_alias_odoo on public.pos_orden_lineas;
create trigger pos_orden_lineas_alias_odoo
before insert or update of codigo_odoo, product_id, match_estado
on public.pos_orden_lineas
for each row
execute function public.trg_pos_linea_alias_odoo();

create or replace function public.trg_resumen_alias_odoo()
returns trigger
language plpgsql
set search_path = public
as $$
declare
  destino uuid;
begin
  if new.product_id is not null then
    select fusionado_en into destino
    from public.products
    where id = new.product_id
      and fusionado_en is not null;
    if destino is not null then
      new.product_id := destino;
    end if;
    return new;
  end if;
  if new.codigo_odoo is null or btrim(new.codigo_odoo) = '' then
    return new;
  end if;
  select producto_id into destino
  from public.producto_codigos_odoo
  where codigo = new.codigo_odoo;
  if destino is not null then
    new.product_id := destino;
  end if;
  return new;
end;
$$;

drop trigger if exists resumen_producto_dia_alias_odoo on public.resumen_producto_dia;
create trigger resumen_producto_dia_alias_odoo
before insert or update of codigo_odoo, product_id
on public.resumen_producto_dia
for each row
execute function public.trg_resumen_alias_odoo();
