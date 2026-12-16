-- La existencia de la ficha es la suma de existencias_movimientos, en la misma transacción.

create or replace function public.aplicar_suma_existencia(pid uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  suma numeric(14, 3);
  hay boolean;
begin
  if pid is null then
    return;
  end if;
  select coalesce(sum(cantidad), 0), count(*) > 0
    into suma, hay
  from public.existencias_movimientos
  where producto_id = pid;
  if hay then
    update public.products set existencia = suma where id = pid;
  else
    update public.products set existencia = null where id = pid;
  end if;
end;
$$;

create or replace function public.sincronizar_existencia_desde_movimientos()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if tg_op = 'UPDATE' and old.producto_id is distinct from new.producto_id then
    perform public.aplicar_suma_existencia(old.producto_id);
  end if;
  perform public.aplicar_suma_existencia(coalesce(new.producto_id, old.producto_id));
  return coalesce(new, old);
end;
$$;

drop trigger if exists trg_sincronizar_existencia_desde_movimientos on public.existencias_movimientos;
create trigger trg_sincronizar_existencia_desde_movimientos
  after insert or update or delete on public.existencias_movimientos
  for each row
  execute function public.sincronizar_existencia_desde_movimientos();

revoke all on function public.aplicar_suma_existencia(uuid) from public, anon, authenticated;
revoke all on function public.sincronizar_existencia_desde_movimientos() from public, anon, authenticated;
grant execute on function public.aplicar_suma_existencia(uuid) to service_role;
grant execute on function public.sincronizar_existencia_desde_movimientos() to service_role;
