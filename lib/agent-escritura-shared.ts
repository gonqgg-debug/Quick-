export const ESCRITURA_AGENT_ENDPOINTS = [
  {
    method: "PATCH",
    path: "/api/agent/metas?mes=YYYY-MM",
    describe:
      "Rodrigo actualiza la meta del mes: monto, pesosDia (lunes a domingo, suman 1 o 100) y diasCerrados (YYYY-MM-DD). Recalcula metaDelDia, metaAcumulada y deficit. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "GET",
    path: "/api/agent/presupuestos?mes=YYYY-MM",
    describe: "Presupuestos del mes (categoría/cuenta y monto) y la ejecución: gastado vs presupuesto, por categoría.",
  },
  {
    method: "POST",
    path: "/api/agent/presupuestos",
    describe:
      "Rodrigo crea un presupuesto. JSON: mes YYYY-MM, categoria, cuenta (opcional), monto y notas. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/presupuestos/{id}",
    describe: "Rodrigo edita monto, categoría, cuenta o notas. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "DELETE",
    path: "/api/agent/presupuestos/{id}",
    describe: "Rodrigo borra un presupuesto. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "POST",
    path: "/api/agent/caja/turnos",
    describe:
      "Rodrigo abre o cierra un turno. JSON: fecha, turno (AM o PM), tipo (pos o disashop; default pos), cajero, reportadoEfectivo, reportadoTarjeta, reportadoUsd, sistemaEfectivo, sistemaTarjeta, notas. tipo=disashop es el cierre de Disashop; puede coexistir con el POS del mismo día y turno. Si tipo no viene y notas trae Disashop, se guarda como disashop para no romper envíos viejos. reportadoEfectivo es el efectivo total en RD$, incluyendo el USD convertido a tasaUsdDop: no restes el USD antes de mandarlo. reportadoUsd va aparte en dólares. El neto DOP es reportadoEfectivo - reportadoUsd * tasaUsdDop. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/caja/turnos/{id}",
    describe:
      "Rodrigo corrige un turno o lo anula (anulado true). PATCH parcial: solo cambia los campos presentes en el JSON; los omitidos se conservan. tipo es pos o disashop. reportadoEfectivo es el efectivo total en RD$ (DOP + USD convertido a tasaUsdDop); si hay dólares manda también reportadoUsd. No mandes el efectivo DOP ya descontado del USD. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "POST",
    path: "/api/agent/caja/ledger",
    describe:
      "Rodrigo registra gasto, depósito, retiro o traspaso. JSON: fecha, caja (Fuerte o Chica), moneda, tipo (Entrada, Salida o traspaso), monto, concepto, compraId, cajaDestino si es traspaso. Dispara ledger.creado. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/caja/ledger/{id}",
    describe: "Rodrigo corrige un movimiento de ledger. Dispara ledger.actualizado. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "DELETE",
    path: "/api/agent/caja/ledger/{id}",
    describe: "Rodrigo borra un movimiento de ledger. Dispara ledger.eliminado. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "GET",
    path: "/api/agent/caja/balances",
    describe: "Saldos de caja fuerte, caja chica, banco y Disashop, con saldo inicial y ajustes.",
  },
  {
    method: "PATCH",
    path: "/api/agent/caja/balances",
    describe:
      "Rodrigo fija saldo inicial o registra un ajuste. JSON: cuenta (caja_fuerte_dop, caja_fuerte_usd, caja_chica_dop, banco_dop, disashop_dop), saldoInicial o ajuste, fecha del ajuste. Motivo obligatorio. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/banco/{id}",
    describe: "Rodrigo corrige un movimiento importado si no está conciliado. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "DELETE",
    path: "/api/agent/banco/{id}",
    describe: "Rodrigo borra un movimiento importado si no está conciliado. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "DELETE",
    path: "/api/agent/compras/{id}",
    describe: "Rodrigo borra una compra duplicada. JSON: motivo. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "POST",
    path: "/api/agent/ventas",
    describe:
      "Rodrigo guarda la venta del día. JSON: fecha YYYY-MM-DD y monto. Hasta ayer es directo. Una fecha más vieja es sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/inventario/movimientos/{id}",
    describe: "Rodrigo anula (anulado true) o corrige la cantidad de un movimiento. Recalcula la existencia. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "POST",
    path: "/api/agent/inventario/conteos/{id}/reabrir",
    describe: "Rodrigo reabre un conteo cerrado y revierte sus ajustes. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/inventario/niveles",
    describe:
      "Rodrigo pone mínimos y máximos en bloque. JSON: items [{ productoId o codigoOdoo, minimo, maximo }]. Directo, sin gonzalo. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/usuarios",
    describe: "Usuarios operativos (cajero, bodega, supervisor, admin).",
  },
  {
    method: "POST",
    path: "/api/agent/usuarios",
    describe: "Rodrigo crea un usuario. JSON: nombre, rol, activo, notas. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/usuarios/{id}",
    describe: "Rodrigo edita un usuario. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "GET",
    path: "/api/agent/tiendas",
    describe: "Tiendas: clave, nombre, activa.",
  },
  {
    method: "POST",
    path: "/api/agent/tiendas",
    describe: "Rodrigo crea una tienda. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/tiendas/{id}",
    describe: "Rodrigo edita una tienda. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "GET",
    path: "/api/agent/ajustes",
    describe: "Ajustes generales: parámetros de Hoy (ratio, umbrales, pesos) y parámetros de caja.",
  },
  {
    method: "PATCH",
    path: "/api/agent/ajustes",
    describe: "Rodrigo edita los ajustes generales. Sensible: aprobadoPor gonzalo y motivo.",
  },
  {
    method: "GET",
    path: "/api/agent/historial?entidad=&entidadId=",
    describe: "Historial de quién cambió qué: actor, aprobadoPor, motivo, antes y después. Incluye si ya se revirtió.",
  },
  {
    method: "POST",
    path: "/api/agent/historial/{id}/revertir",
    describe: "Rodrigo revierte un cambio del historial al valor anterior. Sensible: aprobadoPor gonzalo y motivo.",
  },
] as const;
