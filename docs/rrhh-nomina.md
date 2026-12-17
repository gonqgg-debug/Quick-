# RRHH, nómina y bóveda legal

Módulos de administración (mismo login de admin que el resto del panel). Nada es público.

## Dónde ajustar tasas y fórmulas (contadores)

**Fuente de verdad en código:** [`lib/payroll-config.ts`](../lib/payroll-config.ts)

Ahí están, con comentarios:

- Período de prueba de 90 días y semáforo (verde / amarillo / rojo / prestaciones)
- TSS empleado (AFP, SFS) y patrono (AFP, SFS, SRL, INFOTEP)
- Topes cotizables mensuales separados (`topeSfsMensual`, `topeAfpMensual`, `topeSrlMensual`); `topeCotizableMensual` queda de respaldo si falta alguno
- Tramos anuales de ISR (DGII)
- Preaviso (art. 76), cesantía (art. 80), vacaciones y regalía pascual
- Liquidación estimada con dos totales: desahucio/despido sin causa (preaviso + cesantía + vacaciones + regalía) y derechos adquiridos (solo vacaciones + regalía)
- Divisor de días de salario del mes (23.83 por defecto)

**Overrides sin redesplegar:** tabla `rrhh_nomina_parametros` (una fila, `id = 1`), editable vía `GET/PATCH /api/admin/rrhh/parametros`. El JSON `config` pisa los defaults.

Los recibos **cerrados** no se recalculan: cada nómina guarda `tasas_snapshot` inmutable.

Los valores actuales son un punto de partida 2025. Confirmar con TSS / DGII / Código de Trabajo antes de pagar.

## Archivos

Bucket privado `rrhh-legal`, el mismo patrón que `compras-capturas` (JPG/PNG/WebP/PDF, 4 MB). Ver `lib/rrhh-legal-archivos.ts`.

## Rutas admin

- `/admin/rrhh` directorio
- `/admin/rrhh/[id]` expediente
- `/admin/rrhh/nomina` y `/admin/rrhh/nomina/nueva` calcular
- `/admin/rrhh/nomina/[id]` revisión / cierre
- `/admin/rrhh/nomina/[id]/recibo/[lineaId]` volante imprimible
- `/admin/legal` documentos y préstamos
