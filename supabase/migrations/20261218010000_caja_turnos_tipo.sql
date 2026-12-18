-- Turnos POS y Disashop pueden coexistir el mismo día y turno.

do $$
begin
  if to_regclass('public.caja_turnos') is null then
    return;
  end if;

  alter table public.caja_turnos
    add column if not exists tipo text not null default 'pos';

  update public.caja_turnos
  set tipo = 'disashop'
  where tipo = 'pos'
    and notas is not null
    and notas ilike '%disashop%';
end $$;

do $$
begin
  if to_regclass('public.caja_turnos') is null then
    return;
  end if;

  alter table public.caja_turnos drop constraint if exists caja_turnos_tipo_check;
  alter table public.caja_turnos
    add constraint caja_turnos_tipo_check check (tipo in ('pos', 'disashop'));
end $$;

do $$
declare
  rec record;
begin
  if to_regclass('public.caja_turnos') is null then
    return;
  end if;

  for rec in
    select c.conname
    from pg_constraint c
    join pg_class t on t.oid = c.conrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'caja_turnos'
      and c.contype = 'u'
      and pg_get_constraintdef(c.oid) ~* '\yfecha\y'
      and pg_get_constraintdef(c.oid) ~* '\yturno\y'
      and pg_get_constraintdef(c.oid) !~* '\ytipo\y'
  loop
    execute format('alter table public.caja_turnos drop constraint %I', rec.conname);
  end loop;

  for rec in
    select i.relname as idxname
    from pg_index x
    join pg_class i on i.oid = x.indexrelid
    join pg_class t on t.oid = x.indrelid
    join pg_namespace n on n.oid = t.relnamespace
    where n.nspname = 'public'
      and t.relname = 'caja_turnos'
      and x.indisunique
      and not x.indisprimary
      and pg_get_indexdef(x.indexrelid) ~* '\yfecha\y'
      and pg_get_indexdef(x.indexrelid) ~* '\yturno\y'
      and pg_get_indexdef(x.indexrelid) !~* '\ytipo\y'
  loop
    execute format('drop index if exists public.%I', rec.idxname);
  end loop;
end $$;

do $$
begin
  if to_regclass('public.caja_turnos') is null then
    return;
  end if;
  execute 'create unique index if not exists idx_caja_turnos_fecha_turno_tipo on public.caja_turnos (fecha, turno, tipo)';
end $$;
