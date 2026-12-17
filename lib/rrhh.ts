import { calendarDayKey, todayDayKey } from "@/lib/local-day";
import { toMoney } from "@/lib/money";
import {
  calcularNominaLinea,
  mergePayrollConfig,
  PAYROLL_DEFAULTS,
  recalcNominaConMontos,
  type NominaCalculo,
  type PayrollConfig,
} from "@/lib/payroll-config";
import {
  EMPLEADO_DOC_TIPOS,
  parseAlcance,
  parseDocTipo,
  parseEstatus,
  parseFrecuenciaPago,
  parseTipoPeriodo,
  pruebaDe,
  requireDay,
  requireMoney,
  requireText,
  requireUuid,
  RrhhError,
  textOrNull,
  type Empleado,
  type EmpleadoDocumento,
  type EmpleadoEstatus,
  type Nomina,
  type NominaLinea,
  type NominaResumenEmpleado,
  type TiendaResumen,
} from "@/lib/rrhh-shared";
import { downloadRrhhLegalArchivo, removeRrhhLegalArchivo, storeRrhhLegalArchivo } from "@/lib/rrhh-legal-archivos";
import { getSupabaseAdminClient } from "@/lib/supabase";
import type { CapturaMime } from "@/lib/compra-fiscal";
import { isUuid } from "@/lib/facturas-shared";

const EMPLEADO_SELECT =
  "id, nombre_completo, cedula, telefono, correo, direccion, cargo, tienda_id, fecha_ingreso, salario_base_mensual, frecuencia_pago, banco, numero_cuenta, estatus, notas_internas, fecha_desvinculacion, creado_en, actualizado_en, tiendas ( id, nombre, clave, activa )";

type EmpleadoRow = Record<string, unknown> & {
  tiendas?: { id?: unknown; nombre?: unknown; clave?: unknown; activa?: unknown } | { id?: unknown; nombre?: unknown; clave?: unknown; activa?: unknown }[] | null;
};

function tiendaDe(row: EmpleadoRow): TiendaResumen | null {
  const raw = Array.isArray(row.tiendas) ? row.tiendas[0] : row.tiendas;
  if (!raw || typeof raw.id !== "string") {
    return null;
  }
  return {
    id: raw.id,
    clave: typeof raw.clave === "string" ? raw.clave : "",
    nombre: typeof raw.nombre === "string" ? raw.nombre : "",
    activa: raw.activa !== false,
  };
}

function mapEmpleado(row: EmpleadoRow, hoy = todayDayKey()): Empleado {
  const fechaIngreso = calendarDayKey(row.fecha_ingreso);
  const tienda = tiendaDe(row);
  const frecuencia = parseFrecuenciaPago(row.frecuencia_pago) ?? "quincenal";
  const estatus = parseEstatus(row.estatus) ?? "activo";
  return {
    id: String(row.id),
    nombreCompleto: String(row.nombre_completo ?? ""),
    cedula: typeof row.cedula === "string" && row.cedula.trim() ? row.cedula.trim() : null,
    telefono: typeof row.telefono === "string" && row.telefono.trim() ? row.telefono.trim() : null,
    correo: typeof row.correo === "string" && row.correo.trim() ? row.correo.trim() : null,
    direccion: typeof row.direccion === "string" && row.direccion.trim() ? row.direccion.trim() : null,
    cargo: typeof row.cargo === "string" && row.cargo.trim() ? row.cargo.trim() : null,
    tiendaId: typeof row.tienda_id === "string" ? row.tienda_id : null,
    tiendaNombre: tienda?.nombre ?? null,
    fechaIngreso,
    salarioBaseMensual: toMoney(row.salario_base_mensual),
    frecuenciaPago: frecuencia,
    banco: typeof row.banco === "string" && row.banco.trim() ? row.banco.trim() : null,
    numeroCuenta: typeof row.numero_cuenta === "string" && row.numero_cuenta.trim() ? row.numero_cuenta.trim() : null,
    estatus,
    notasInternas: typeof row.notas_internas === "string" && row.notas_internas.trim() ? row.notas_internas : null,
    fechaDesvinculacion: calendarDayKey(row.fecha_desvinculacion) || null,
    creadoEn: typeof row.creado_en === "string" ? row.creado_en : "",
    actualizadoEn: typeof row.actualizado_en === "string" ? row.actualizado_en : "",
    prueba: pruebaDe(fechaIngreso, hoy),
  };
}

function mapDocumento(row: Record<string, unknown>, empleadoNombre?: string): EmpleadoDocumento {
  return {
    id: String(row.id),
    empleadoId: String(row.empleado_id),
    empleadoNombre,
    tipo: parseDocTipo(row.tipo) ?? "otro",
    nota: typeof row.nota === "string" && row.nota.trim() ? row.nota.trim() : null,
    fecha: calendarDayKey(row.fecha) || todayDayKey(),
    filename: typeof row.filename === "string" && row.filename ? row.filename : "documento",
    mime: typeof row.mime === "string" ? row.mime : "",
    tieneArchivo: Boolean(row.storage_path),
  };
}

function mapLinea(row: Record<string, unknown>): NominaLinea {
  return {
    id: String(row.id),
    nominaId: String(row.nomina_id),
    empleadoId: String(row.empleado_id),
    nombreCompleto: String(row.nombre_completo ?? ""),
    cedula: typeof row.cedula === "string" ? row.cedula : null,
    cargo: typeof row.cargo === "string" ? row.cargo : null,
    fechaIngreso: calendarDayKey(row.fecha_ingreso) || null,
    frecuenciaPago: parseFrecuenciaPago(row.frecuencia_pago) ?? "quincenal",
    salarioBasePeriodo: toMoney(row.salario_base_periodo),
    horasExtras: toMoney(row.horas_extras),
    feriados: toMoney(row.feriados),
    bonos: toMoney(row.bonos),
    otrosIngresos: toMoney(row.otros_ingresos),
    totalIngresos: toMoney(row.total_ingresos),
    afpEmpleado: toMoney(row.afp_empleado),
    sfsEmpleado: toMoney(row.sfs_empleado),
    isr: toMoney(row.isr),
    adelantos: toMoney(row.adelantos),
    prestamos: toMoney(row.prestamos),
    otrosDescuentos: toMoney(row.otros_descuentos),
    totalDeducciones: toMoney(row.total_deducciones),
    neto: toMoney(row.neto),
    afpPatronal: toMoney(row.afp_patronal),
    sfsPatronal: toMoney(row.sfs_patronal),
    srlPatronal: toMoney(row.srl_patronal),
    infotepPatronal: toMoney(row.infotep_patronal),
    totalAportesPatronales: toMoney(row.total_aportes_patronales),
    costoEmpresa: toMoney(row.costo_empresa),
  };
}

function payloadFromCalculo(empleado: Empleado, calc: NominaCalculo): Record<string, unknown> {
  return {
    empleado_id: empleado.id,
    nombre_completo: empleado.nombreCompleto,
    cedula: empleado.cedula,
    cargo: empleado.cargo,
    fecha_ingreso: empleado.fechaIngreso || null,
    frecuencia_pago: empleado.frecuenciaPago,
    salario_base_periodo: calc.ingresos.salarioBasePeriodo,
    horas_extras: calc.ingresos.horasExtras,
    feriados: calc.ingresos.feriados,
    bonos: calc.ingresos.bonos,
    otros_ingresos: calc.ingresos.otrosIngresos,
    total_ingresos: calc.totalIngresos,
    afp_empleado: calc.afpEmpleado,
    sfs_empleado: calc.sfsEmpleado,
    isr: calc.isr,
    adelantos: calc.otras.adelantos,
    prestamos: calc.otras.prestamos,
    otros_descuentos: calc.otras.otrosDescuentos,
    total_deducciones: calc.totalDeduccionesEmpleado,
    neto: calc.neto,
    afp_patronal: calc.afpPatronal,
    sfs_patronal: calc.sfsPatronal,
    srl_patronal: calc.srlPatronal,
    infotep_patronal: calc.infotepPatronal,
    total_aportes_patronales: calc.totalAportesPatronales,
    costo_empresa: calc.costoEmpresa,
    snapshot: calc,
  };
}

export async function listTiendas(): Promise<TiendaResumen[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("tiendas").select("id, clave, nombre, activa").order("nombre");
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => ({
    id: String(row.id),
    clave: String(row.clave ?? ""),
    nombre: String(row.nombre ?? ""),
    activa: row.activa !== false,
  }));
}

export async function getPayrollParametros(): Promise<PayrollConfig> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_nomina_parametros")
    .select("empresa_razon_social, empresa_rnc, config")
    .eq("id", 1)
    .maybeSingle();
  if (error) {
    throw error;
  }
  const overlay = (data?.config && typeof data.config === "object" ? data.config : {}) as Partial<PayrollConfig>;
  return mergePayrollConfig({
    ...overlay,
    empresaRazonSocial: typeof data?.empresa_razon_social === "string" ? data.empresa_razon_social : overlay.empresaRazonSocial,
    empresaRnc: typeof data?.empresa_rnc === "string" ? data.empresa_rnc : overlay.empresaRnc,
  });
}

export async function savePayrollParametros(patch: Partial<PayrollConfig>): Promise<PayrollConfig> {
  const current = await getPayrollParametros();
  const next = mergePayrollConfig({ ...current, ...patch });
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase.from("rrhh_nomina_parametros").upsert({
    id: 1,
    empresa_razon_social: next.empresaRazonSocial,
    empresa_rnc: next.empresaRnc,
    config: next,
    actualizado_en: new Date().toISOString(),
  });
  if (error) {
    throw error;
  }
  return next;
}

function parseEmpleadoBody(body: Record<string, unknown>, partial: boolean): Record<string, unknown> {
  const payload: Record<string, unknown> = { actualizado_en: new Date().toISOString() };
  if (!partial || "nombreCompleto" in body) {
    payload.nombre_completo = requireText(body.nombreCompleto, "El nombre");
  }
  if (!partial || "cedula" in body) {
    payload.cedula = textOrNull(body.cedula, 20);
  }
  if (!partial || "telefono" in body) {
    payload.telefono = textOrNull(body.telefono, 40);
  }
  if (!partial || "correo" in body) {
    payload.correo = textOrNull(body.correo, 120);
  }
  if (!partial || "direccion" in body) {
    payload.direccion = textOrNull(body.direccion, 400);
  }
  if (!partial || "cargo" in body) {
    payload.cargo = textOrNull(body.cargo, 120);
  }
  if (!partial || "tiendaId" in body) {
    const tiendaId = body.tiendaId;
    if (tiendaId == null || tiendaId === "") {
      payload.tienda_id = null;
    } else {
      payload.tienda_id = requireUuid(tiendaId, "La tienda");
    }
  }
  if (!partial || "fechaIngreso" in body) {
    payload.fecha_ingreso = requireDay(body.fechaIngreso, "La fecha de ingreso");
  }
  if (!partial || "salarioBaseMensual" in body) {
    payload.salario_base_mensual = requireMoney(body.salarioBaseMensual, "El salario");
  }
  if (!partial || "frecuenciaPago" in body) {
    const frecuencia = parseFrecuenciaPago(body.frecuenciaPago);
    if (!frecuencia) {
      throw new RrhhError("La frecuencia de pago tiene que ser quincenal o mensual");
    }
    payload.frecuencia_pago = frecuencia;
  }
  if (!partial || "banco" in body) {
    payload.banco = textOrNull(body.banco, 80);
  }
  if (!partial || "numeroCuenta" in body) {
    payload.numero_cuenta = textOrNull(body.numeroCuenta, 40);
  }
  if (!partial || "estatus" in body) {
    const estatus = parseEstatus(body.estatus);
    if (!estatus) {
      throw new RrhhError("El estatus no es válido");
    }
    payload.estatus = estatus;
    if (estatus === "desvinculado") {
      payload.fecha_desvinculacion =
        calendarDayKey(body.fechaDesvinculacion) || todayDayKey();
    } else if (!partial || "fechaDesvinculacion" in body) {
      payload.fecha_desvinculacion = calendarDayKey(body.fechaDesvinculacion) || null;
    }
  }
  if (!partial || "notasInternas" in body) {
    payload.notas_internas = textOrNull(body.notasInternas, 8000);
  }
  return payload;
}

export async function listEmpleados(filtro: {
  q?: string | null;
  estatus?: EmpleadoEstatus | null;
  tiendaId?: string | null;
}): Promise<{ empleados: Empleado[]; tiendas: TiendaResumen[] }> {
  const supabase = getSupabaseAdminClient();
  let query = supabase.from("rrhh_empleados").select(EMPLEADO_SELECT).order("nombre_completo");
  if (filtro.estatus) {
    query = query.eq("estatus", filtro.estatus);
  }
  if (filtro.tiendaId && isUuid(filtro.tiendaId)) {
    query = query.eq("tienda_id", filtro.tiendaId);
  }
  if (filtro.q && filtro.q.trim()) {
    const q = filtro.q.trim().replace(/[%_,]/g, " ");
    query = query.or(`nombre_completo.ilike.%${q}%,cedula.ilike.%${q}%,cargo.ilike.%${q}%`);
  }
  const { data, error } = await query;
  if (error) {
    throw error;
  }
  return {
    empleados: (data ?? []).map((row) => mapEmpleado(row as EmpleadoRow)),
    tiendas: await listTiendas(),
  };
}

export async function getEmpleado(id: string): Promise<{
  empleado: Empleado;
  documentos: EmpleadoDocumento[];
  nominas: NominaResumenEmpleado[];
  parametros: PayrollConfig;
  tiendas: TiendaResumen[];
}> {
  if (!isUuid(id)) {
    throw new RrhhError("El empleado no existe", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("rrhh_empleados").select(EMPLEADO_SELECT).eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new RrhhError("El empleado no existe", 404);
  }
  const [documentos, nominas, parametros, tiendas] = await Promise.all([
    listDocumentosEmpleado(id),
    listNominasDeEmpleado(id),
    getPayrollParametros(),
    listTiendas(),
  ]);
  return { empleado: mapEmpleado(data as EmpleadoRow), documentos, nominas, parametros, tiendas };
}

export async function createEmpleado(body: Record<string, unknown>): Promise<Empleado> {
  const payload = parseEmpleadoBody(body, false);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("rrhh_empleados").insert(payload).select(EMPLEADO_SELECT).single();
  if (error) {
    if (error.code === "23505") {
      throw new RrhhError("Ya existe un empleado con esa cédula");
    }
    throw error;
  }
  return mapEmpleado(data as EmpleadoRow);
}

export async function updateEmpleado(id: string, body: Record<string, unknown>): Promise<Empleado> {
  if (!isUuid(id)) {
    throw new RrhhError("El empleado no existe", 404);
  }
  const payload = parseEmpleadoBody(body, true);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("rrhh_empleados").update(payload).eq("id", id).select(EMPLEADO_SELECT).maybeSingle();
  if (error) {
    if (error.code === "23505") {
      throw new RrhhError("Ya existe un empleado con esa cédula");
    }
    throw error;
  }
  if (!data) {
    throw new RrhhError("El empleado no existe", 404);
  }
  return mapEmpleado(data as EmpleadoRow);
}

export async function listDocumentosEmpleado(empleadoId: string): Promise<EmpleadoDocumento[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_empleado_documentos")
    .select("id, empleado_id, tipo, nota, fecha, storage_path, filename, mime, creado_en")
    .eq("empleado_id", empleadoId)
    .order("fecha", { ascending: false });
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => mapDocumento(row as Record<string, unknown>));
}

export async function listDocumentosLaborales(): Promise<EmpleadoDocumento[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_empleado_documentos")
    .select("id, empleado_id, tipo, nota, fecha, storage_path, filename, mime, creado_en, rrhh_empleados ( nombre_completo )")
    .order("fecha", { ascending: false });
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => {
    const nested = (row as { rrhh_empleados?: { nombre_completo?: unknown } | { nombre_completo?: unknown }[] }).rrhh_empleados;
    const nombre = Array.isArray(nested) ? nested[0]?.nombre_completo : nested?.nombre_completo;
    return mapDocumento(row as Record<string, unknown>, typeof nombre === "string" ? nombre : undefined);
  });
}

export async function addDocumentoEmpleado(input: {
  empleadoId: string;
  tipo: string;
  nota?: string | null;
  fecha?: string | null;
  bytes: Uint8Array;
  mime: CapturaMime;
  filename: string;
}): Promise<EmpleadoDocumento> {
  const empleadoId = requireUuid(input.empleadoId, "El empleado");
  const tipo = parseDocTipo(input.tipo);
  if (!tipo) {
    throw new RrhhError(`El tipo de documento tiene que ser ${EMPLEADO_DOC_TIPOS.map((item) => item.id).join(", ")}`);
  }
  const path = await storeRrhhLegalArchivo(`empleados/${empleadoId}`, input.bytes, input.mime);
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_empleado_documentos")
    .insert({
      empleado_id: empleadoId,
      tipo,
      nota: textOrNull(input.nota, 500),
      fecha: input.fecha && calendarDayKey(input.fecha) ? calendarDayKey(input.fecha) : todayDayKey(),
      storage_path: path,
      filename: input.filename.slice(0, 180),
      mime: input.mime,
    })
    .select("id, empleado_id, tipo, nota, fecha, storage_path, filename, mime, creado_en")
    .single();
  if (error) {
    await removeRrhhLegalArchivo(path);
    throw error;
  }
  return mapDocumento(data as Record<string, unknown>);
}

export async function loadDocumentoEmpleado(empleadoId: string, docId: string) {
  if (!isUuid(empleadoId) || !isUuid(docId)) {
    return null;
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_empleado_documentos")
    .select("storage_path, filename, mime")
    .eq("id", docId)
    .eq("empleado_id", empleadoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  const path = typeof data?.storage_path === "string" ? data.storage_path : "";
  if (!path) {
    return null;
  }
  const file = await downloadRrhhLegalArchivo(path);
  if (!file) {
    return null;
  }
  return {
    bytes: file.bytes,
    mime: file.mime,
    filename: typeof data?.filename === "string" ? data.filename : "documento",
  };
}

export async function deleteDocumentoEmpleado(empleadoId: string, docId: string): Promise<void> {
  if (!isUuid(empleadoId) || !isUuid(docId)) {
    throw new RrhhError("El documento no existe", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_empleado_documentos")
    .select("storage_path")
    .eq("id", docId)
    .eq("empleado_id", empleadoId)
    .maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new RrhhError("El documento no existe", 404);
  }
  const { error: delError } = await supabase.from("rrhh_empleado_documentos").delete().eq("id", docId);
  if (delError) {
    throw delError;
  }
  await removeRrhhLegalArchivo(typeof data.storage_path === "string" ? data.storage_path : null);
}

async function listNominasDeEmpleado(empleadoId: string): Promise<NominaResumenEmpleado[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_nomina_lineas")
    .select("id, nomina_id, neto, rrhh_nominas ( id, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago, estado )")
    .eq("empleado_id", empleadoId)
    .order("nomina_id", { ascending: false });
  if (error) {
    throw error;
  }
  const items: NominaResumenEmpleado[] = [];
  for (const row of data ?? []) {
    const nested = (row as { rrhh_nominas?: Record<string, unknown> | Record<string, unknown>[] }).rrhh_nominas;
    const nomina = Array.isArray(nested) ? nested[0] : nested;
    if (!nomina) {
      continue;
    }
    items.push({
      id: String(nomina.id),
      tipoPeriodo: parseTipoPeriodo(nomina.tipo_periodo) ?? "mes",
      fechaInicio: calendarDayKey(nomina.fecha_inicio),
      fechaFin: calendarDayKey(nomina.fecha_fin),
      fechaPago: calendarDayKey(nomina.fecha_pago) || null,
      estado: nomina.estado === "cerrada" ? "cerrada" : "borrador",
      neto: toMoney(row.neto),
    });
  }
  return items;
}

function mapNomina(row: Record<string, unknown>, lineas: NominaLinea[]): Nomina {
  return {
    id: String(row.id),
    tipoPeriodo: parseTipoPeriodo(row.tipo_periodo) ?? "mes",
    fechaInicio: calendarDayKey(row.fecha_inicio),
    fechaFin: calendarDayKey(row.fecha_fin),
    fechaPago: calendarDayKey(row.fecha_pago) || null,
    alcance: parseAlcance(row.alcance) ?? "todos",
    empleadoId: typeof row.empleado_id === "string" ? row.empleado_id : null,
    tiendaId: typeof row.tienda_id === "string" ? row.tienda_id : null,
    estado: row.estado === "cerrada" ? "cerrada" : "borrador",
    empresaRazonSocial: typeof row.empresa_razon_social === "string" ? row.empresa_razon_social : PAYROLL_DEFAULTS.empresaRazonSocial,
    empresaRnc: typeof row.empresa_rnc === "string" ? row.empresa_rnc : "",
    tasasSnapshot: mergePayrollConfig(row.tasas_snapshot as Partial<PayrollConfig>),
    creadoEn: typeof row.creado_en === "string" ? row.creado_en : "",
    cerradoEn: typeof row.cerrado_en === "string" ? row.cerrado_en : null,
    lineas,
  };
}

export async function listNominas(): Promise<Nomina[]> {
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase
    .from("rrhh_nominas")
    .select("id, tipo_periodo, fecha_inicio, fecha_fin, fecha_pago, alcance, empleado_id, tienda_id, estado, empresa_razon_social, empresa_rnc, tasas_snapshot, creado_en, cerrado_en")
    .order("creado_en", { ascending: false })
    .limit(80);
  if (error) {
    throw error;
  }
  return (data ?? []).map((row) => mapNomina(row as Record<string, unknown>, []));
}

export async function getNomina(id: string): Promise<Nomina> {
  if (!isUuid(id)) {
    throw new RrhhError("La nómina no existe", 404);
  }
  const supabase = getSupabaseAdminClient();
  const { data, error } = await supabase.from("rrhh_nominas").select("*").eq("id", id).maybeSingle();
  if (error) {
    throw error;
  }
  if (!data) {
    throw new RrhhError("La nómina no existe", 404);
  }
  const { data: lineas, error: lineasError } = await supabase
    .from("rrhh_nomina_lineas")
    .select("*")
    .eq("nomina_id", id)
    .order("nombre_completo");
  if (lineasError) {
    throw lineasError;
  }
  return mapNomina(data as Record<string, unknown>, (lineas ?? []).map((row) => mapLinea(row as Record<string, unknown>)));
}

export async function crearNomina(body: Record<string, unknown>, creadoPor: string | null): Promise<Nomina> {
  const tipoPeriodo = parseTipoPeriodo(body.tipoPeriodo);
  if (!tipoPeriodo) {
    throw new RrhhError("El período tiene que ser 1ra quincena, 2da quincena o mes completo");
  }
  const fechaInicio = requireDay(body.fechaInicio, "La fecha de inicio");
  const fechaFin = requireDay(body.fechaFin, "La fecha de fin");
  if (fechaFin < fechaInicio) {
    throw new RrhhError("La fecha de fin no puede ir antes del inicio");
  }
  const alcance = parseAlcance(body.alcance) ?? (body.empleadoId ? "empleado" : body.tiendaId ? "tienda" : "todos");
  const empleadoId = body.empleadoId ? requireUuid(body.empleadoId, "El empleado") : null;
  const tiendaId = body.tiendaId ? requireUuid(body.tiendaId, "La tienda") : null;
  const fechaPago = calendarDayKey(body.fechaPago) || null;
  const config = await getPayrollParametros();
  let seleccion: Empleado[];
  if (alcance === "empleado") {
    if (!empleadoId) {
      throw new RrhhError("Elige un empleado");
    }
    const ficha = await getEmpleado(empleadoId);
    seleccion = [ficha.empleado];
  } else {
    const { empleados } = await listEmpleados({
      estatus: "activo",
      tiendaId: alcance === "tienda" ? tiendaId : null,
    });
    seleccion = empleados;
  }
  if (seleccion.length === 0) {
    throw new RrhhError("No hay empleados activos para este cálculo");
  }
  const supabase = getSupabaseAdminClient();
  const { data: nomina, error } = await supabase
    .from("rrhh_nominas")
    .insert({
      tipo_periodo: tipoPeriodo,
      fecha_inicio: fechaInicio,
      fecha_fin: fechaFin,
      fecha_pago: fechaPago,
      alcance,
      empleado_id: alcance === "empleado" ? empleadoId : null,
      tienda_id: alcance === "tienda" ? tiendaId : null,
      estado: "borrador",
      empresa_razon_social: config.empresaRazonSocial,
      empresa_rnc: config.empresaRnc,
      tasas_snapshot: config,
      creado_por: creadoPor,
    })
    .select("*")
    .single();
  if (error || !nomina) {
    throw error ?? new RrhhError("No pudimos crear la nómina", 500);
  }
  const lineas = seleccion.map((empleado) => ({
    nomina_id: nomina.id,
    ...payloadFromCalculo(
      empleado,
      calcularNominaLinea({
        salarioMensual: empleado.salarioBaseMensual,
        frecuencia: tipoPeriodo === "mes" ? "mensual" : "quincenal",
        config,
      })
    ),
  }));
  const { error: lineasError } = await supabase.from("rrhh_nomina_lineas").insert(lineas);
  if (lineasError) {
    await supabase.from("rrhh_nominas").delete().eq("id", nomina.id);
    throw lineasError;
  }
  return getNomina(String(nomina.id));
}

export async function ajustarNomina(id: string, body: Record<string, unknown>): Promise<Nomina> {
  const nomina = await getNomina(id);
  if (nomina.estado === "cerrada") {
    throw new RrhhError("Esta nómina ya está cerrada");
  }
  const supabase = getSupabaseAdminClient();
  if ("fechaPago" in body) {
    const { error } = await supabase
      .from("rrhh_nominas")
      .update({ fecha_pago: calendarDayKey(body.fechaPago) || null })
      .eq("id", id);
    if (error) {
      throw error;
    }
  }
  const lineas = Array.isArray(body.lineas) ? body.lineas : [];
  for (const raw of lineas) {
    if (!raw || typeof raw !== "object") {
      continue;
    }
    const item = raw as Record<string, unknown>;
    const linea = nomina.lineas.find((row) => row.id === item.id);
    if (!linea) {
      continue;
    }
    const ingresos = {
      salarioBasePeriodo: toMoney(item.salarioBasePeriodo ?? linea.salarioBasePeriodo),
      horasExtras: toMoney(item.horasExtras ?? linea.horasExtras),
      feriados: toMoney(item.feriados ?? linea.feriados),
      bonos: toMoney(item.bonos ?? linea.bonos),
      otrosIngresos: toMoney(item.otrosIngresos ?? linea.otrosIngresos),
    };
    const otras = {
      adelantos: toMoney(item.adelantos ?? linea.adelantos),
      prestamos: toMoney(item.prestamos ?? linea.prestamos),
      otrosDescuentos: toMoney(item.otrosDescuentos ?? linea.otrosDescuentos),
    };
    const recalcStatutory = item.recalcular !== false;
    const calc = recalcStatutory
      ? calcularNominaLinea({
          salarioMensual: 0,
          frecuencia: linea.frecuenciaPago,
          ingresos,
          otras,
          config: nomina.tasasSnapshot,
        })
      : {
          ingresos,
          ...recalcNominaConMontos({
            ingresos,
            otras,
            afpEmpleado: toMoney(item.afpEmpleado ?? linea.afpEmpleado),
            sfsEmpleado: toMoney(item.sfsEmpleado ?? linea.sfsEmpleado),
            isr: toMoney(item.isr ?? linea.isr),
            afpPatronal: toMoney(item.afpPatronal ?? linea.afpPatronal),
            sfsPatronal: toMoney(item.sfsPatronal ?? linea.sfsPatronal),
            srlPatronal: toMoney(item.srlPatronal ?? linea.srlPatronal),
            infotepPatronal: toMoney(item.infotepPatronal ?? linea.infotepPatronal),
          }),
          afpEmpleado: toMoney(item.afpEmpleado ?? linea.afpEmpleado),
          sfsEmpleado: toMoney(item.sfsEmpleado ?? linea.sfsEmpleado),
          isr: toMoney(item.isr ?? linea.isr),
          afpPatronal: toMoney(item.afpPatronal ?? linea.afpPatronal),
          sfsPatronal: toMoney(item.sfsPatronal ?? linea.sfsPatronal),
          srlPatronal: toMoney(item.srlPatronal ?? linea.srlPatronal),
          infotepPatronal: toMoney(item.infotepPatronal ?? linea.infotepPatronal),
          otras,
          baseCotizable: 0,
          baseAfp: 0,
          baseSfs: 0,
          baseSrl: 0,
          gravableMensual: 0,
        };
    const { error } = await supabase
      .from("rrhh_nomina_lineas")
      .update({
        salario_base_periodo: calc.ingresos.salarioBasePeriodo,
        horas_extras: calc.ingresos.horasExtras,
        feriados: calc.ingresos.feriados,
        bonos: calc.ingresos.bonos,
        otros_ingresos: calc.ingresos.otrosIngresos,
        total_ingresos: calc.totalIngresos,
        afp_empleado: calc.afpEmpleado,
        sfs_empleado: calc.sfsEmpleado,
        isr: calc.isr,
        adelantos: calc.otras.adelantos,
        prestamos: calc.otras.prestamos,
        otros_descuentos: calc.otras.otrosDescuentos,
        total_deducciones: calc.totalDeduccionesEmpleado,
        neto: calc.neto,
        afp_patronal: calc.afpPatronal,
        sfs_patronal: calc.sfsPatronal,
        srl_patronal: calc.srlPatronal,
        infotep_patronal: calc.infotepPatronal,
        total_aportes_patronales: calc.totalAportesPatronales,
        costo_empresa: calc.costoEmpresa,
        snapshot: calc,
      })
      .eq("id", linea.id)
      .eq("nomina_id", id);
    if (error) {
      throw error;
    }
  }
  return getNomina(id);
}

export async function cerrarNomina(id: string, cerradoPor: string | null): Promise<Nomina> {
  const nomina = await getNomina(id);
  if (nomina.estado === "cerrada") {
    return nomina;
  }
  if (nomina.lineas.length === 0) {
    throw new RrhhError("No se puede cerrar una nómina sin líneas");
  }
  const supabase = getSupabaseAdminClient();
  const { error } = await supabase
    .from("rrhh_nominas")
    .update({
      estado: "cerrada",
      cerrado_en: new Date().toISOString(),
      cerrado_por: cerradoPor,
      fecha_pago: nomina.fechaPago || todayDayKey(),
    })
    .eq("id", id)
    .eq("estado", "borrador");
  if (error) {
    throw error;
  }
  return getNomina(id);
}

export function rrhhFailure(error: unknown, fallback: string): { error: string; status: number } {
  if (error instanceof RrhhError) {
    return { error: error.message, status: error.status };
  }
  console.error("[rrhh]", error);
  return { error: fallback, status: 500 };
}
