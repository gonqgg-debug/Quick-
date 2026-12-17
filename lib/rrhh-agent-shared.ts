export const RRHH_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/rrhh/empleados?q=&estatus=&tiendaId=",
    describe:
      "Directorio de empleados. q busca por nombre o cédula. estatus: activo, inactivo o desvinculado. Solo Rodrigo. Trae cargo, tienda, salario, frecuencia y el semáforo de los 90 días de prueba.",
  },
  {
    method: "POST",
    path: "/api/agent/rrhh/empleados",
    describe:
      "Rodrigo crea un empleado. JSON: nombreCompleto, cedula, telefono, correo, direccion, cargo, tiendaId, fechaIngreso, salarioBaseMensual, frecuenciaPago, banco, numeroCuenta, estatus y notasInternas. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/rrhh/empleados/{id}",
    describe:
      "Ficha del empleado con documentos, historial de nómina y liquidación estimada desglosada: preaviso, cesantía, vacaciones y regalía. Trae totalDesahucio (despido sin causa) y totalDerechosAdquiridos (solo vacaciones + regalía, para renuncia o salida antes de 3 meses). Solo Rodrigo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/rrhh/empleados/{id}",
    describe: "Rodrigo corrige los campos enviados. Si pasa a desvinculado, manda fechaDesvinculacion. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/rrhh/empleados/{id}/documentos",
    describe: "Documentos laborales del empleado: contrato, cédula, amonestación, recibo u otro. Sin bytes. Solo Rodrigo.",
  },
  {
    method: "POST",
    path: "/api/agent/rrhh/empleados/{id}/documentos",
    describe:
      "Rodrigo sube un PDF o imagen al expediente. Multipart: archivo, tipo, nota y fecha. También entra en la bóveda legal (categoría laboral) sin duplicar el archivo. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/rrhh/empleados/{id}/documentos/{docId}",
    describe: "Descarga un documento laboral. Solo Rodrigo.",
  },
  {
    method: "DELETE",
    path: "/api/agent/rrhh/empleados/{id}/documentos/{docId}",
    describe: "Rodrigo borra un documento laboral. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/rrhh/nominas",
    describe: "Nóminas calculadas, las más recientes primero. Solo Rodrigo.",
  },
  {
    method: "POST",
    path: "/api/agent/rrhh/nominas",
    describe:
      "Rodrigo calcula una nómina. JSON: tipoPeriodo (quincena_1, quincena_2 o mes), fechaInicio, fechaFin, fechaPago, alcance (empleado, tienda o todos), empleadoId o tiendaId. Queda en borrador, editable. Historial.",
  },
  {
    method: "GET",
    path: "/api/agent/rrhh/nominas/{id}",
    describe: "Una nómina con líneas: ingresos, TSS, ISR, aportes patronales y neto. Solo Rodrigo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/rrhh/nominas/{id}",
    describe:
      "Rodrigo ajusta ingresos u otras deducciones de las líneas mientras está en borrador. Recalcula TSS, ISR y neto. Queda el historial.",
  },
  {
    method: "POST",
    path: "/api/agent/rrhh/nominas/{id}/cerrar",
    describe: "Rodrigo cierra la nómina: snapshot inmutable. No se vuelve a editar. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/rrhh/parametros",
    describe:
      "Tasas de TSS, ISR y prestaciones. Topes cotizables separados: topeSfsMensual, topeAfpMensual y topeSrlMensual; topeCotizableMensual queda de respaldo si falta alguno. Lo que no está en la tabla sale de lib/payroll-config.ts. Solo Rodrigo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/rrhh/parametros",
    describe: "Rodrigo guarda overrides de tasas. Queda el historial.",
  },
] as const;

export const LEGAL_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/legal/documentos?categoria=&alerta=",
    describe:
      "Bóveda legal: corporativo_fiscal, comercial_locales y laboral (los de RRHH, sin duplicar archivos). alerta: vencidos, 15, 30 o 60. Solo Rodrigo.",
  },
  {
    method: "POST",
    path: "/api/agent/legal/documentos",
    describe:
      "Rodrigo registra un documento. JSON o multipart: titulo, categoria (no laboral), numeroReferencia, entidad, fechaEmision, fechaVencimiento, estatus, notas y archivo. Queda el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/legal/documentos/{id}",
    describe: "Descarga el archivo de un documento de la bóveda. Solo Rodrigo. Los laborales se bajan por RRHH.",
  },
  {
    method: "PATCH",
    path: "/api/agent/legal/documentos/{id}",
    describe: "Rodrigo corrige metadatos o reemplaza el archivo. No edita los laborales desde aquí. Historial.",
  },
  {
    method: "DELETE",
    path: "/api/agent/legal/documentos/{id}",
    describe: "Rodrigo borra un documento de la bóveda. No borra el expediente de RRHH. Historial.",
  },
  {
    method: "GET",
    path: "/api/agent/legal/prestamos",
    describe: "Préstamos con saldo, cuotas y resumen de deuda vigente. Solo Rodrigo.",
  },
  {
    method: "POST",
    path: "/api/agent/legal/prestamos",
    describe:
      "Rodrigo registra un préstamo. JSON o multipart: acreedor, concepto, montoOriginal, moneda, tasaInteres, cuotaPeriodica, frecuencia, diaPago, fechaInicio, fechaVencimiento, notas y archivo del contrato. Historial.",
  },
  {
    method: "GET",
    path: "/api/agent/legal/prestamos/{id}",
    describe: "Descarga el contrato adjunto del préstamo. Solo Rodrigo.",
  },
  {
    method: "PATCH",
    path: "/api/agent/legal/prestamos/{id}",
    describe: "Rodrigo corrige el préstamo o adjunta el contrato. Historial.",
  },
  {
    method: "POST",
    path: "/api/agent/legal/prestamos/{id}/pagos",
    describe: "Rodrigo registra un pago: fecha, monto, capital, interes y nota. Actualiza el saldo. Historial.",
  },
  {
    method: "GET",
    path: "/api/agent/legal/prestamos/{id}/pagos/{pagoId}",
    describe: "Descarga el comprobante de un pago. Solo Rodrigo.",
  },
] as const;
