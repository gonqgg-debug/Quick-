-- Memoria de lo que la tienda ya decidió. No mueve stock.
-- Las escrituras las hace el servidor (service_role); los agentes solo leen el contexto.

create table if not exists public.hechos (
  id uuid primary key default gen_random_uuid(),
  sujeto_tipo text not null,
  sujeto_id uuid not null,
  tipo text not null,
  texto text not null,
  proveedor_id uuid references public.proveedores (id) on delete set null,
  fuente_tabla text not null,
  fuente_id uuid,
  actor text not null,
  ocurrido_en timestamptz not null default now(),
  idempotencia text not null,
  constraint hechos_sujeto_tipo_check check (sujeto_tipo in ('producto', 'proveedor')),
  constraint hechos_tipo_check check (tipo in ('alias', 'ligue', 'pregunta', 'conteo', 'recepcion', 'fusion')),
  constraint hechos_texto_check check (char_length(btrim(texto)) >= 1 and char_length(texto) <= 500),
  constraint hechos_fuente_tabla_check check (char_length(btrim(fuente_tabla)) >= 1),
  constraint hechos_actor_check check (char_length(btrim(actor)) >= 1),
  constraint hechos_idempotencia_check check (char_length(btrim(idempotencia)) >= 3),
  unique (idempotencia)
);

create index if not exists idx_hechos_sujeto
  on public.hechos (sujeto_tipo, sujeto_id, ocurrido_en desc);

create index if not exists idx_hechos_proveedor
  on public.hechos (proveedor_id, ocurrido_en desc)
  where proveedor_id is not null;

revoke all on table public.hechos from anon, authenticated, public;
grant all on table public.hechos to service_role;

alter table public.hechos enable row level security;
alter table public.hechos force row level security;

drop policy if exists "service_role_hechos_all" on public.hechos;
create policy "service_role_hechos_all"
  on public.hechos
  for all
  to service_role
  using (true)
  with check (true);
