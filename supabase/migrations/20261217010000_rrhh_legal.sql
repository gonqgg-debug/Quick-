-- RRHH / nómina y bóveda legal + préstamos.
-- Tasas y fórmulas viven en lib/payroll-config.ts; esta tabla solo guarda overrides.

create table if not exists public.rrhh_nomina_parametros (
  id integer primary key default 1 check (id = 1),
  empresa_razon_social text not null default 'Quick! Mini Market',
  empresa_rnc text not null default '',
  config jsonb not null default '{}'::jsonb,
  actualizado_en timestamptz not null default now()
);

insert into public.rrhh_nomina_parametros (id)
values (1)
on conflict (id) do nothing;

create table if not exists public.rrhh_empleados (
  id uuid primary key default gen_random_uuid(),
  nombre_completo text not null,
  cedula text,
  telefono text,
  correo text,
  direccion text,
  cargo text,
  tienda_id uuid references public.tiendas (id) on delete set null,
  fecha_ingreso date not null,
  salario_base_mensual numeric(14, 2) not null default 0,
  frecuencia_pago text not null default 'quincenal',
  banco text,
  numero_cuenta text,
  estatus text not null default 'activo',
  notas_internas text,
  fecha_desvinculacion date,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint rrhh_empleados_nombre_check check (char_length(btrim(nombre_completo)) >= 1),
  constraint rrhh_empleados_salario_check check (salario_base_mensual >= 0),
  constraint rrhh_empleados_frecuencia_check check (frecuencia_pago in ('quincenal', 'mensual')),
  constraint rrhh_empleados_estatus_check check (estatus in ('activo', 'inactivo', 'desvinculado'))
);

create index if not exists idx_rrhh_empleados_estatus on public.rrhh_empleados (estatus, nombre_completo);
create index if not exists idx_rrhh_empleados_tienda on public.rrhh_empleados (tienda_id);
create unique index if not exists idx_rrhh_empleados_cedula
  on public.rrhh_empleados (cedula)
  where cedula is not null and btrim(cedula) <> '';

create table if not exists public.rrhh_empleado_documentos (
  id uuid primary key default gen_random_uuid(),
  empleado_id uuid not null references public.rrhh_empleados (id) on delete cascade,
  tipo text not null,
  nota text,
  fecha date not null default (now() at time zone 'America/Santo_Domingo')::date,
  storage_path text,
  filename text,
  mime text,
  creado_en timestamptz not null default now(),
  constraint rrhh_empleado_documentos_tipo_check check (
    tipo in ('contrato', 'cedula', 'amonestacion_acta', 'recibo_firmado', 'otro')
  )
);

create index if not exists idx_rrhh_empleado_documentos_empleado
  on public.rrhh_empleado_documentos (empleado_id, creado_en desc);

create table if not exists public.rrhh_nominas (
  id uuid primary key default gen_random_uuid(),
  tipo_periodo text not null,
  fecha_inicio date not null,
  fecha_fin date not null,
  fecha_pago date,
  alcance text not null default 'todos',
  empleado_id uuid references public.rrhh_empleados (id) on delete set null,
  tienda_id uuid references public.tiendas (id) on delete set null,
  estado text not null default 'borrador',
  empresa_razon_social text not null,
  empresa_rnc text not null default '',
  tasas_snapshot jsonb not null,
  creado_por text,
  creado_en timestamptz not null default now(),
  cerrado_en timestamptz,
  cerrado_por text,
  constraint rrhh_nominas_tipo_check check (tipo_periodo in ('quincena_1', 'quincena_2', 'mes')),
  constraint rrhh_nominas_alcance_check check (alcance in ('empleado', 'tienda', 'todos')),
  constraint rrhh_nominas_estado_check check (estado in ('borrador', 'cerrada')),
  constraint rrhh_nominas_fechas_check check (fecha_fin >= fecha_inicio)
);

create index if not exists idx_rrhh_nominas_estado on public.rrhh_nominas (estado, fecha_inicio desc);

create table if not exists public.rrhh_nomina_lineas (
  id uuid primary key default gen_random_uuid(),
  nomina_id uuid not null references public.rrhh_nominas (id) on delete cascade,
  empleado_id uuid not null references public.rrhh_empleados (id) on delete restrict,
  nombre_completo text not null,
  cedula text,
  cargo text,
  fecha_ingreso date,
  frecuencia_pago text not null,
  salario_base_periodo numeric(14, 2) not null default 0,
  horas_extras numeric(14, 2) not null default 0,
  feriados numeric(14, 2) not null default 0,
  bonos numeric(14, 2) not null default 0,
  otros_ingresos numeric(14, 2) not null default 0,
  total_ingresos numeric(14, 2) not null default 0,
  afp_empleado numeric(14, 2) not null default 0,
  sfs_empleado numeric(14, 2) not null default 0,
  isr numeric(14, 2) not null default 0,
  adelantos numeric(14, 2) not null default 0,
  prestamos numeric(14, 2) not null default 0,
  otros_descuentos numeric(14, 2) not null default 0,
  total_deducciones numeric(14, 2) not null default 0,
  neto numeric(14, 2) not null default 0,
  afp_patronal numeric(14, 2) not null default 0,
  sfs_patronal numeric(14, 2) not null default 0,
  srl_patronal numeric(14, 2) not null default 0,
  infotep_patronal numeric(14, 2) not null default 0,
  total_aportes_patronales numeric(14, 2) not null default 0,
  costo_empresa numeric(14, 2) not null default 0,
  snapshot jsonb not null default '{}'::jsonb,
  constraint rrhh_nomina_lineas_unica unique (nomina_id, empleado_id)
);

create index if not exists idx_rrhh_nomina_lineas_empleado
  on public.rrhh_nomina_lineas (empleado_id, nomina_id desc);

create table if not exists public.legal_documentos (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  categoria text not null,
  numero_referencia text,
  entidad text,
  fecha_emision date,
  fecha_vencimiento date,
  estatus text not null default 'vigente',
  notas text,
  storage_path text,
  filename text,
  mime text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint legal_documentos_titulo_check check (char_length(btrim(titulo)) >= 1),
  constraint legal_documentos_categoria_check check (categoria in ('corporativo_fiscal', 'comercial_locales')),
  constraint legal_documentos_estatus_check check (estatus in ('vigente', 'vencido', 'archivado'))
);

create index if not exists idx_legal_documentos_cat on public.legal_documentos (categoria, fecha_vencimiento);

create table if not exists public.legal_prestamos (
  id uuid primary key default gen_random_uuid(),
  acreedor text not null,
  concepto text,
  monto_original numeric(14, 2) not null,
  moneda text not null default 'DOP',
  tasa_interes numeric(8, 4),
  cuota_periodica numeric(14, 2),
  frecuencia text not null default 'mensual',
  dia_pago integer,
  fecha_inicio date not null,
  fecha_vencimiento date,
  saldo_pendiente numeric(14, 2) not null,
  estatus text not null default 'vigente',
  notas text,
  storage_path text,
  filename text,
  mime text,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now(),
  constraint legal_prestamos_acreedor_check check (char_length(btrim(acreedor)) >= 1),
  constraint legal_prestamos_monto_check check (monto_original >= 0 and saldo_pendiente >= 0),
  constraint legal_prestamos_moneda_check check (moneda in ('DOP', 'USD')),
  constraint legal_prestamos_frecuencia_check check (frecuencia in ('semanal', 'quincenal', 'mensual')),
  constraint legal_prestamos_estatus_check check (estatus in ('vigente', 'saldado')),
  constraint legal_prestamos_dia_check check (dia_pago is null or (dia_pago >= 1 and dia_pago <= 31))
);

create index if not exists idx_legal_prestamos_estatus on public.legal_prestamos (estatus, fecha_vencimiento);

create table if not exists public.legal_prestamo_pagos (
  id uuid primary key default gen_random_uuid(),
  prestamo_id uuid not null references public.legal_prestamos (id) on delete cascade,
  fecha date not null,
  monto numeric(14, 2) not null,
  capital numeric(14, 2),
  interes numeric(14, 2),
  nota text,
  storage_path text,
  filename text,
  mime text,
  creado_en timestamptz not null default now(),
  constraint legal_prestamo_pagos_monto_check check (monto > 0)
);

create index if not exists idx_legal_prestamo_pagos_prestamo
  on public.legal_prestamo_pagos (prestamo_id, fecha desc);

revoke all on table public.rrhh_nomina_parametros from anon, authenticated, public;
revoke all on table public.rrhh_empleados from anon, authenticated, public;
revoke all on table public.rrhh_empleado_documentos from anon, authenticated, public;
revoke all on table public.rrhh_nominas from anon, authenticated, public;
revoke all on table public.rrhh_nomina_lineas from anon, authenticated, public;
revoke all on table public.legal_documentos from anon, authenticated, public;
revoke all on table public.legal_prestamos from anon, authenticated, public;
revoke all on table public.legal_prestamo_pagos from anon, authenticated, public;

grant all on table public.rrhh_nomina_parametros to service_role;
grant all on table public.rrhh_empleados to service_role;
grant all on table public.rrhh_empleado_documentos to service_role;
grant all on table public.rrhh_nominas to service_role;
grant all on table public.rrhh_nomina_lineas to service_role;
grant all on table public.legal_documentos to service_role;
grant all on table public.legal_prestamos to service_role;
grant all on table public.legal_prestamo_pagos to service_role;

alter table public.rrhh_nomina_parametros enable row level security;
alter table public.rrhh_nomina_parametros force row level security;
alter table public.rrhh_empleados enable row level security;
alter table public.rrhh_empleados force row level security;
alter table public.rrhh_empleado_documentos enable row level security;
alter table public.rrhh_empleado_documentos force row level security;
alter table public.rrhh_nominas enable row level security;
alter table public.rrhh_nominas force row level security;
alter table public.rrhh_nomina_lineas enable row level security;
alter table public.rrhh_nomina_lineas force row level security;
alter table public.legal_documentos enable row level security;
alter table public.legal_documentos force row level security;
alter table public.legal_prestamos enable row level security;
alter table public.legal_prestamos force row level security;
alter table public.legal_prestamo_pagos enable row level security;
alter table public.legal_prestamo_pagos force row level security;

drop policy if exists "service_role_rrhh_nomina_parametros_all" on public.rrhh_nomina_parametros;
create policy "service_role_rrhh_nomina_parametros_all" on public.rrhh_nomina_parametros for all to service_role using (true) with check (true);
drop policy if exists "service_role_rrhh_empleados_all" on public.rrhh_empleados;
create policy "service_role_rrhh_empleados_all" on public.rrhh_empleados for all to service_role using (true) with check (true);
drop policy if exists "service_role_rrhh_empleado_documentos_all" on public.rrhh_empleado_documentos;
create policy "service_role_rrhh_empleado_documentos_all" on public.rrhh_empleado_documentos for all to service_role using (true) with check (true);
drop policy if exists "service_role_rrhh_nominas_all" on public.rrhh_nominas;
create policy "service_role_rrhh_nominas_all" on public.rrhh_nominas for all to service_role using (true) with check (true);
drop policy if exists "service_role_rrhh_nomina_lineas_all" on public.rrhh_nomina_lineas;
create policy "service_role_rrhh_nomina_lineas_all" on public.rrhh_nomina_lineas for all to service_role using (true) with check (true);
drop policy if exists "service_role_legal_documentos_all" on public.legal_documentos;
create policy "service_role_legal_documentos_all" on public.legal_documentos for all to service_role using (true) with check (true);
drop policy if exists "service_role_legal_prestamos_all" on public.legal_prestamos;
create policy "service_role_legal_prestamos_all" on public.legal_prestamos for all to service_role using (true) with check (true);
drop policy if exists "service_role_legal_prestamo_pagos_all" on public.legal_prestamo_pagos;
create policy "service_role_legal_prestamo_pagos_all" on public.legal_prestamo_pagos for all to service_role using (true) with check (true);
