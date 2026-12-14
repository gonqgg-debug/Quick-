-- La existencia sigue siendo la suma de existencias_movimientos.
-- ocurrido_en es la hora del hecho (la venta, la recepción o el conteo), no la hora en que se guardó.
-- anaquel y depósito pueden quedar vacíos: null significa que esa ubicación no se contó.

alter table public.existencias_movimientos
  add column if not exists ocurrido_en timestamptz;

update public.existencias_movimientos
set ocurrido_en = creado_en
where ocurrido_en is null;

alter table public.existencias_movimientos
  alter column ocurrido_en set default now();

create index if not exists idx_existencias_movimientos_ocurrido
  on public.existencias_movimientos (producto_id, ocurrido_en desc);

alter table public.inventario_sesiones
  add column if not exists contado_en timestamptz;

alter table public.inventario_sesion_lineas drop constraint if exists inventario_sesion_lineas_ubicacion_check;
alter table public.inventario_sesion_lineas
  add constraint inventario_sesion_lineas_ubicacion_check
  check (ubicacion in ('almacen', 'gondola', 'nevera', 'anaquel', 'deposito'));

alter table public.inventario_sesion_lineas drop constraint if exists inventario_sesion_lineas_cantidad_check;
alter table public.inventario_sesion_lineas
  alter column cantidad drop not null;
alter table public.inventario_sesion_lineas
  add constraint inventario_sesion_lineas_cantidad_check
  check (cantidad is null or cantidad >= 0);
