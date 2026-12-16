-- Un proveedor puede pedir por más de un canal (WhatsApp y visita, etc.).

alter table public.proveedores drop constraint if exists proveedores_canal_pedido_check;

alter table public.proveedores
  add constraint proveedores_canal_pedido_check
  check (
    canal_pedido is null
    or canal_pedido ~ '^(whatsapp|visita|llamada|portal)(,(whatsapp|visita|llamada|portal))*$'
  );
