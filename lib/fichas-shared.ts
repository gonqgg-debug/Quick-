import { createHash } from "node:crypto";
import { normalizarDescripcion, resolverUnidades, type FacturaPresentacion } from "@/lib/facturas-shared";

export const UNIDADES_CONTENIDO = ["ml", "L", "g", "kg", "oz", "lb", "unidades"] as const;
export const FORMAS_VENTA = ["unidad", "peso", "granel"] as const;
export const TIPOS_BARRA = ["unidad", "empaque", "caja"] as const;
export const TIPOS_FOTO = ["frente", "codigo", "empaque", "estante"] as const;
export const FUENTES_PRESENTACION = ["conteo", "factura", "proveedor", "persona"] as const;
export const FUENTES_NIVEL = ["manual", "calculado"] as const;
export const ROLES_CONTACTO = ["vendedor", "supervisor", "cobros", "despacho"] as const;
export const CANALES_PEDIDO = ["whatsapp", "visita", "llamada", "portal"] as const;
export const DIAS_SEMANA = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"] as const;
export const UBICACIONES = ["almacen", "gondola", "nevera"] as const;
export const TIPOS_MOVIMIENTO = ["conteo", "ajuste", "recepcion", "venta", "merma", "consumo_interno", "devolucion"] as const;
export const ESTADOS_PEDIDO = ["borrador", "aprobado", "enviado", "recibido"] as const;
export const PRESENTACIONES_EMPAQUE = ["paquete", "caja", "fardo", "otro"] as const;

export type UnidadContenido = (typeof UNIDADES_CONTENIDO)[number];
export type FormaVenta = (typeof FORMAS_VENTA)[number];
export type TipoBarra = (typeof TIPOS_BARRA)[number];
export type TipoFoto = (typeof TIPOS_FOTO)[number];
export type FuentePresentacion = (typeof FUENTES_PRESENTACION)[number];
export type FuenteNivel = (typeof FUENTES_NIVEL)[number];
export type RolContacto = (typeof ROLES_CONTACTO)[number];
export type CanalPedido = (typeof CANALES_PEDIDO)[number];
export type DiaSemana = (typeof DIAS_SEMANA)[number];
export type UbicacionConteo = (typeof UBICACIONES)[number];
export type TipoMovimiento = (typeof TIPOS_MOVIMIENTO)[number];
export type EstadoPedido = (typeof ESTADOS_PEDIDO)[number];

export type AccionFicha = "ficha" | "presentacion" | "alias" | "proveedor" | "inventario" | "pedido" | "telefonos";

const ESCRIBE: Record<Exclude<AccionFicha, "telefonos">, readonly string[]> = {
  ficha: ["rodrigo", "phillip"],
  presentacion: ["rodrigo", "phillip"],
  alias: ["rodrigo", "phillip"],
  proveedor: ["rodrigo"],
  inventario: ["rodrigo"],
  pedido: ["rodrigo"],
};

export class FichaError extends Error {
  status: number;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "FichaError";
    this.status = status;
  }
}

export function puedeEscribir(rol: string, accion: Exclude<AccionFicha, "telefonos">): boolean {
  return ESCRIBE[accion].includes(rol);
}

/** Los teléfonos de un contacto solo los leen Rodrigo y Phillip, y solo en proveedores. */
export function puedeVerTelefonos(rol: string): boolean {
  return rol === "rodrigo" || rol === "phillip";
}

/** Un bot nunca aprueba. Solo una persona (la sesión del panel) puede pasar el pedido a aprobado. */
export function puedeAprobarPedido(actor: string): boolean {
  return actor === "admin" || actor === "persona";
}

export function redondear(value: number, digits: number): number {
  const factor = 10 ** digits;
  return Math.round((value + Number.EPSILON) * factor) / factor;
}

export function esEsquemaPendiente(error: unknown): boolean {
  const message = error instanceof Error ? error.message : typeof error === "object" && error && "message" in error ? String((error as { message: unknown }).message) : String(error ?? "");
  return /does not exist|schema cache/i.test(message);
}

const DIA_ALIAS: Record<string, DiaSemana> = {
  lunes: "lunes",
  lun: "lunes",
  martes: "martes",
  mar: "martes",
  miercoles: "miercoles",
  mie: "miercoles",
  jueves: "jueves",
  jue: "jueves",
  viernes: "viernes",
  vie: "viernes",
  sabado: "sabado",
  sab: "sabado",
  domingo: "domingo",
  dom: "domingo",
};

function sinAcento(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "");
}

export function leerDia(value: unknown): DiaSemana | null {
  if (typeof value !== "string") {
    return null;
  }
  return DIA_ALIAS[sinAcento(value)] ?? null;
}

export function leerDias(value: unknown): DiaSemana[] {
  const lista = Array.isArray(value) ? value : typeof value === "string" ? value.split(/[, ]+/) : null;
  if (!lista) {
    throw new FichaError("Los días tienen que ser una lista: lunes, martes, miercoles, jueves, viernes, sabado o domingo");
  }
  const dias: DiaSemana[] = [];
  for (const item of lista) {
    if (typeof item === "string" && !item.trim()) {
      continue;
    }
    const dia = leerDia(item);
    if (!dia) {
      throw new FichaError("Un día no es válido. Usa lunes, martes, miercoles, jueves, viernes, sabado o domingo");
    }
    if (!dias.includes(dia)) {
      dias.push(dia);
    }
  }
  return DIAS_SEMANA.filter((dia) => dias.includes(dia));
}

export function leerUnidadContenido(value: unknown): UnidadContenido | null {
  if (typeof value !== "string" || !value.trim()) {
    return null;
  }
  const text = value.trim();
  if (text === "L" || text.toLowerCase() === "l") {
    return "L";
  }
  const found = UNIDADES_CONTENIDO.find((item) => item === text.toLowerCase());
  return found ?? null;
}

export function leerFormaVenta(value: unknown): FormaVenta | null {
  if (typeof value !== "string") {
    return null;
  }
  const text = sinAcento(value);
  return FORMAS_VENTA.find((item) => item === text) ?? null;
}

function numero(value: unknown): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : Number(value);
  return Number.isFinite(number) ? number : null;
}

function texto(value: unknown, max: number): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  return trimmed ? trimmed.slice(0, max) : null;
}

export type CodigoBarrasInput = {
  codigo: string;
  tipo: TipoBarra;
  presentacionId: string | null;
};

export type FichaProductoPatch = {
  contenido?: number | null;
  unidadContenido?: UnidadContenido | null;
  formaVenta?: FormaVenta;
  notas?: string | null;
  minimo?: number | null;
  maximo?: number | null;
  multiploPedido?: number | null;
  puntoReorden?: number | null;
  fuenteNivel?: FuenteNivel;
  nombre?: string;
  precio?: number;
  categoria?: string;
  marca?: string | null;
  codigoBarras?: string | null;
  codigoOdoo?: string | null;
  costo?: number | null;
  tasaItbis?: 0 | 16 | 18;
};

const TASAS = new Set([0, 16, 18]);

/** Solo los campos presentes en el cuerpo. Un campo ausente no se toca. */
export function parseFichaProducto(body: Record<string, unknown>): { patch: FichaProductoPatch; codigosBarras?: CodigoBarrasInput[] } {
  const patch: FichaProductoPatch = {};
  if ("contenido" in body || "unidadContenido" in body) {
    const contenido = "contenido" in body ? (body.contenido == null || body.contenido === "" ? null : numero(body.contenido)) : undefined;
    const unidad = "unidadContenido" in body ? (body.unidadContenido == null || body.unidadContenido === "" ? null : leerUnidadContenido(body.unidadContenido)) : undefined;
    if ("contenido" in body && body.contenido != null && body.contenido !== "" && contenido == null) {
      throw new FichaError("El contenido tiene que ser un número");
    }
    if (contenido != null && !(contenido > 0)) {
      throw new FichaError("El contenido tiene que ser mayor que cero");
    }
    if ("unidadContenido" in body && body.unidadContenido != null && body.unidadContenido !== "" && !unidad) {
      throw new FichaError("La unidad de contenido tiene que ser ml, L, g, kg, oz, lb o unidades");
    }
    if ((contenido != null && unidad === null) || (contenido === null && unidad != null)) {
      throw new FichaError("El contenido y la unidad van juntos. Para quitarlos manda los dos en null");
    }
    if ("contenido" in body && !("unidadContenido" in body) && contenido != null) {
      throw new FichaError("Con el contenido manda unidadContenido: ml, L, g, kg, oz, lb o unidades");
    }
    if ("unidadContenido" in body && !("contenido" in body) && unidad) {
      throw new FichaError("Con la unidad manda el contenido");
    }
    if ("contenido" in body) {
      patch.contenido = contenido ?? null;
    }
    if ("unidadContenido" in body) {
      patch.unidadContenido = unidad ?? null;
    }
  }
  if ("formaVenta" in body) {
    const forma = leerFormaVenta(body.formaVenta);
    if (!forma) {
      throw new FichaError("La forma de venta tiene que ser unidad, peso o granel");
    }
    patch.formaVenta = forma;
  }
  if ("notas" in body) {
    patch.notas = texto(body.notas, 2000);
  }
  if ("minimo" in body) {
    patch.minimo = leerNivel(body.minimo, "El mínimo");
  }
  if ("maximo" in body) {
    patch.maximo = leerNivel(body.maximo, "El máximo");
  }
  if ("puntoReorden" in body) {
    patch.puntoReorden = leerNivel(body.puntoReorden, "El punto de reorden");
  }
  if ("multiploPedido" in body || "multiplo" in body) {
    const raw = "multiploPedido" in body ? body.multiploPedido : body.multiplo;
    if (raw == null || raw === "") {
      patch.multiploPedido = null;
    } else {
      const multiplo = numero(raw);
      if (multiplo == null || !(multiplo > 0)) {
        throw new FichaError("El múltiplo de pedido tiene que ser mayor que cero");
      }
      patch.multiploPedido = multiplo;
    }
  }
  if ("fuente" in body || "fuenteNivel" in body) {
    const raw = "fuenteNivel" in body ? body.fuenteNivel : body.fuente;
    const fuente = typeof raw === "string" ? (sinAcento(raw) as FuenteNivel) : null;
    if (!fuente || !FUENTES_NIVEL.includes(fuente)) {
      throw new FichaError("La fuente del mínimo y el máximo tiene que ser manual o calculado");
    }
    patch.fuenteNivel = fuente;
  }
  if ("nombre" in body) {
    const nombre = texto(body.nombre, 200);
    if (!nombre) {
      throw new FichaError("El nombre no puede quedar vacío");
    }
    patch.nombre = nombre;
  }
  if ("precio" in body) {
    const precio = numero(body.precio);
    if (precio == null || precio < 0) {
      throw new FichaError("El precio no es válido");
    }
    patch.precio = precio;
  }
  if ("categoria" in body) {
    const categoria = texto(body.categoria, 120);
    if (!categoria) {
      throw new FichaError("La categoría no puede quedar vacía");
    }
    patch.categoria = categoria;
  }
  if ("marca" in body) {
    patch.marca = texto(body.marca, 120);
  }
  if ("codigoBarras" in body) {
    patch.codigoBarras = body.codigoBarras == null || body.codigoBarras === "" ? null : texto(body.codigoBarras, 32);
  }
  if ("codigoOdoo" in body) {
    if (body.codigoOdoo == null || body.codigoOdoo === "") {
      patch.codigoOdoo = null;
    } else if (typeof body.codigoOdoo !== "string" || !body.codigoOdoo.trim()) {
      throw new FichaError("El código de Odoo no es válido");
    } else if (body.codigoOdoo.trim().length > 80) {
      throw new FichaError("El código de Odoo es demasiado largo");
    } else {
      patch.codigoOdoo = body.codigoOdoo.trim();
    }
  }
  if ("costo" in body) {
    if (body.costo == null || body.costo === "") {
      patch.costo = null;
    } else {
      const costo = numero(body.costo);
      if (costo == null || costo < 0) {
        throw new FichaError("El costo no es válido");
      }
      patch.costo = costo;
    }
  }
  if ("tasaItbis" in body) {
    const tasa = numero(body.tasaItbis);
    if (tasa == null || !TASAS.has(tasa)) {
      throw new FichaError("La tasa de ITBIS tiene que ser 0, 16 o 18");
    }
    patch.tasaItbis = tasa as 0 | 16 | 18;
  }
  let codigosBarras: CodigoBarrasInput[] | undefined;
  if ("codigosBarras" in body) {
    codigosBarras = parseCodigosBarras(body.codigosBarras);
  }
  if (Object.keys(patch).length === 0 && !codigosBarras) {
    throw new FichaError("No hay cambios");
  }
  return { patch, codigosBarras };
}

function leerNivel(value: unknown, etiqueta: string): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = numero(value);
  if (number == null || number < 0) {
    throw new FichaError(`${etiqueta} tiene que ser cero o más`);
  }
  return number;
}

export function validarNiveles(minimo: number | null, maximo: number | null, puntoReorden: number | null): void {
  if (minimo != null && maximo != null && maximo < minimo) {
    throw new FichaError("El máximo no puede ser menor que el mínimo");
  }
  if (puntoReorden != null && maximo != null && puntoReorden > maximo) {
    throw new FichaError("El punto de reorden no puede pasar el máximo");
  }
  if (puntoReorden != null && minimo != null && puntoReorden < minimo) {
    throw new FichaError("El punto de reorden no puede quedar bajo el mínimo");
  }
}

export function parseCodigosBarras(value: unknown): CodigoBarrasInput[] {
  if (!Array.isArray(value)) {
    throw new FichaError("codigosBarras tiene que ser una lista");
  }
  const vistos = new Set<string>();
  const codigos: CodigoBarrasInput[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      throw new FichaError("Cada código de barras necesita codigo y tipo");
    }
    const record = item as Record<string, unknown>;
    const codigo = texto(record.codigo, 32);
    const tipo = typeof record.tipo === "string" ? (sinAcento(record.tipo) as TipoBarra) : null;
    if (!codigo || codigo.length < 4) {
      throw new FichaError("El código de barras tiene que tener al menos 4 caracteres");
    }
    if (!tipo || !TIPOS_BARRA.includes(tipo)) {
      throw new FichaError("El tipo de código de barras tiene que ser unidad, empaque o caja");
    }
    const presentacionId = typeof record.presentacionId === "string" && record.presentacionId.trim() ? record.presentacionId.trim() : null;
    if (tipo === "caja" && !presentacionId) {
      throw new FichaError("Un código de barras de caja tiene que apuntar a una presentación");
    }
    if (vistos.has(codigo)) {
      continue;
    }
    vistos.add(codigo);
    codigos.push({ codigo, tipo, presentacionId });
  }
  return codigos;
}

const FOTO_MIME = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp"]);
const FOTO_MAX = 4 * 1024 * 1024;

export function fotoDesdeBase64(base64: string, mime: string | null): { bytes: Uint8Array; mime: string; sha256: string } {
  const limpio = base64.replace(/^data:[^;]+;base64,/, "").replace(/\s/g, "");
  const bytes = Uint8Array.from(Buffer.from(limpio, "base64"));
  if (!bytes.byteLength) {
    throw new FichaError("La foto está vacía");
  }
  if (bytes.byteLength > FOTO_MAX) {
    throw new FichaError("La foto pasa de 4 MB");
  }
  const detectado = mimeFoto(bytes) ?? (mime && FOTO_MIME.has(mime) ? (mime === "image/jpg" ? "image/jpeg" : mime) : null);
  if (!detectado) {
    throw new FichaError("La foto tiene que ser JPG, PNG o WebP");
  }
  return { bytes, mime: detectado, sha256: createHash("sha256").update(bytes).digest("hex") };
}

export function mimeFoto(bytes: Uint8Array): string | null {
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return "image/jpeg";
  }
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47) {
    return "image/png";
  }
  if (bytes.length >= 12 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50) {
    return "image/webp";
  }
  return null;
}

export function fotoRepetida(hashes: readonly string[], sha256: string): boolean {
  return hashes.includes(sha256);
}

export type PresentacionExtra = {
  codigoBarras?: string | null;
  fuente?: FuentePresentacion | null;
  confirmadoPor?: string | null;
  confirmadoEn?: string | null;
  esPresentacionCompra?: boolean;
};

export function parsePresentacionExtra(body: Record<string, unknown>): PresentacionExtra {
  const extra: PresentacionExtra = {};
  if ("codigoBarras" in body) {
    extra.codigoBarras = body.codigoBarras == null || body.codigoBarras === "" ? null : texto(body.codigoBarras, 32);
  }
  if ("fuente" in body) {
    if (body.fuente == null || body.fuente === "") {
      extra.fuente = null;
    } else {
      const fuente = typeof body.fuente === "string" ? (sinAcento(body.fuente) as FuentePresentacion) : null;
      if (!fuente || !FUENTES_PRESENTACION.includes(fuente)) {
        throw new FichaError("La fuente tiene que ser conteo, factura, proveedor o persona");
      }
      extra.fuente = fuente;
    }
  }
  if ("confirmadoPor" in body) {
    extra.confirmadoPor = texto(body.confirmadoPor, 120);
  }
  if ("confirmadoEn" in body) {
    if (body.confirmadoEn == null || body.confirmadoEn === "") {
      extra.confirmadoEn = null;
    } else if (typeof body.confirmadoEn === "string" && !Number.isNaN(Date.parse(body.confirmadoEn))) {
      extra.confirmadoEn = new Date(body.confirmadoEn).toISOString();
    } else {
      throw new FichaError("confirmadoEn no es una fecha");
    }
  }
  if ("esPresentacionCompra" in body) {
    extra.esPresentacionCompra = body.esPresentacionCompra === true;
  }
  return extra;
}

export type ContactoEntrada = {
  nombre?: string;
  telefono?: string | null;
  whatsapp?: string | null;
  rol?: RolContacto | null;
  lineasMarcas?: string | null;
  principal?: boolean;
};

export function parseContacto(body: Record<string, unknown>, parcial: boolean): ContactoEntrada {
  const entrada: ContactoEntrada = {};
  if (!parcial || "nombre" in body) {
    const nombre = texto(body.nombre, 120);
    if (!nombre) {
      throw new FichaError("El contacto necesita un nombre");
    }
    entrada.nombre = nombre;
  }
  if ("telefono" in body) {
    entrada.telefono = texto(body.telefono, 40);
  }
  if ("whatsapp" in body) {
    entrada.whatsapp = texto(body.whatsapp, 40);
  }
  if ("rol" in body) {
    if (body.rol == null || body.rol === "") {
      entrada.rol = null;
    } else {
      const rol = typeof body.rol === "string" ? (sinAcento(body.rol) as RolContacto) : null;
      if (!rol || !ROLES_CONTACTO.includes(rol)) {
        throw new FichaError("El rol tiene que ser vendedor, supervisor, cobros o despacho");
      }
      entrada.rol = rol;
    }
  }
  if ("lineasMarcas" in body) {
    entrada.lineasMarcas = texto(body.lineasMarcas, 500);
  }
  if ("principal" in body) {
    entrada.principal = body.principal === true;
  }
  if (parcial && Object.keys(entrada).length === 0) {
    throw new FichaError("No hay cambios");
  }
  return entrada;
}

export type ContactoPublico = {
  id: string;
  nombre: string;
  rol: RolContacto | null;
  lineasMarcas: string | null;
  principal: boolean;
  telefono?: string | null;
  whatsapp?: string | null;
};

export function contactoParaRol(
  contacto: { id: string; nombre: string; rol: RolContacto | null; lineasMarcas: string | null; principal: boolean; telefono: string | null; whatsapp: string | null },
  rol: string
): ContactoPublico {
  const base = {
    id: contacto.id,
    nombre: contacto.nombre,
    rol: contacto.rol,
    lineasMarcas: contacto.lineasMarcas,
    principal: contacto.principal,
  };
  if (!puedeVerTelefonos(rol)) {
    return base;
  }
  return { ...base, telefono: contacto.telefono, whatsapp: contacto.whatsapp };
}

export const NOTAS_PROVEEDOR_MAX = 8000;

export function leerNotasProveedor(value: unknown): string | null {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value !== "string") {
    throw new FichaError("Las notas tienen que ser texto");
  }
  const trimmed = value.trim();
  if (trimmed.length > NOTAS_PROVEEDOR_MAX) {
    throw new FichaError(`Las notas no pueden pasar de ${NOTAS_PROVEEDOR_MAX} caracteres`);
  }
  return trimmed || null;
}

export type CalendarioProveedor = {
  diasPedido: DiaSemana[];
  diasEntrega: DiaSemana[];
  leadTimeDias: number | null;
  frecuenciaDias: number | null;
  canalPedido: CanalPedido[];
  /** Alias de pedidoMinimoMonto (RD$). Se mantiene para no romper clientes viejos. */
  pedidoMinimo: number | null;
  pedidoMinimoMonto: number | null;
  pedidoMinimoCajas: number | null;
  entregaFacturaConsolidada: boolean;
};

/** Acepta un canal, una lista o un texto separado por coma. */
export function leerCanalesPedido(value: unknown): CanalPedido[] {
  const bruto = Array.isArray(value)
    ? value
    : typeof value === "string"
      ? value.split(/[,;|/]+/)
      : [];
  const vistos = new Set<CanalPedido>();
  const canales: CanalPedido[] = [];
  for (const item of bruto) {
    if (typeof item !== "string") {
      continue;
    }
    const canal = sinAcento(item) as CanalPedido;
    if (!CANALES_PEDIDO.includes(canal) || vistos.has(canal)) {
      continue;
    }
    vistos.add(canal);
    canales.push(canal);
  }
  return canales;
}

export function parseCalendario(body: Record<string, unknown>): Partial<CalendarioProveedor> {
  const calendario: Partial<CalendarioProveedor> = {};
  if ("diasPedido" in body) {
    calendario.diasPedido = leerDias(body.diasPedido);
  }
  if ("diasEntrega" in body) {
    calendario.diasEntrega = leerDias(body.diasEntrega);
  }
  if ("leadTimeDias" in body) {
    if (body.leadTimeDias == null || body.leadTimeDias === "") {
      calendario.leadTimeDias = null;
    } else {
      const dias = numero(body.leadTimeDias);
      if (dias == null || dias < 0 || !Number.isInteger(dias)) {
        throw new FichaError("leadTimeDias tiene que ser un entero de cero o más");
      }
      calendario.leadTimeDias = dias;
    }
  }
  if ("frecuenciaDias" in body) {
    if (body.frecuenciaDias == null || body.frecuenciaDias === "") {
      calendario.frecuenciaDias = null;
    } else {
      const dias = numero(body.frecuenciaDias);
      if (dias == null || dias <= 0 || !Number.isInteger(dias)) {
        throw new FichaError("frecuenciaDias tiene que ser un entero mayor que cero");
      }
      calendario.frecuenciaDias = dias;
    }
  }
  if ("canalPedido" in body) {
    if (body.canalPedido == null || body.canalPedido === "") {
      calendario.canalPedido = [];
    } else {
      const canales = leerCanalesPedido(body.canalPedido);
      if (!canales.length) {
        throw new FichaError("El canal de pedido tiene que ser whatsapp, visita, llamada o portal; puedes mandar varios");
      }
      calendario.canalPedido = canales;
    }
  }
  if ("pedidoMinimoMonto" in body || "pedidoMinimo" in body) {
    const raw = "pedidoMinimoMonto" in body ? body.pedidoMinimoMonto : body.pedidoMinimo;
    if (raw == null || raw === "") {
      calendario.pedidoMinimoMonto = null;
      calendario.pedidoMinimo = null;
    } else {
      const minimo = numero(raw);
      if (minimo == null || minimo < 0) {
        throw new FichaError("El pedido mínimo en RD$ no es válido");
      }
      calendario.pedidoMinimoMonto = minimo;
      calendario.pedidoMinimo = minimo;
    }
  }
  if ("pedidoMinimoCajas" in body) {
    if (body.pedidoMinimoCajas == null || body.pedidoMinimoCajas === "") {
      calendario.pedidoMinimoCajas = null;
    } else {
      const cajas = numero(body.pedidoMinimoCajas);
      if (cajas == null || cajas < 0) {
        throw new FichaError("El pedido mínimo en cajas no es válido");
      }
      calendario.pedidoMinimoCajas = cajas;
    }
  }
  if ("entregaFacturaConsolidada" in body) {
    calendario.entregaFacturaConsolidada = body.entregaFacturaConsolidada === true;
  }
  return calendario;
}

export function diferencias(
  antes: Record<string, unknown>,
  despues: Record<string, unknown>
): Array<{ campo: string; antes: unknown; despues: unknown }> {
  const campos = Array.from(new Set([...Object.keys(antes), ...Object.keys(despues)])).sort();
  return campos
    .filter((campo) => JSON.stringify(antes[campo] ?? null) !== JSON.stringify(despues[campo] ?? null))
    .map((campo) => ({ campo, antes: antes[campo] ?? null, despues: despues[campo] ?? null }));
}

export function unidadesContadas(input: {
  cantidad: number | null;
  cajas: number | null;
  sueltas: number | null;
  unidadesPorCaja: number | null;
}): number {
  const usaEmpaque = input.cajas != null || input.sueltas != null;
  if (!usaEmpaque) {
    if (input.cantidad == null || input.cantidad < 0) {
      throw new FichaError("Manda cantidad en unidades de venta, o cajas y sueltas");
    }
    return redondear(input.cantidad, 3);
  }
  const cajas = input.cajas ?? 0;
  const sueltas = input.sueltas ?? 0;
  if (cajas < 0 || sueltas < 0) {
    throw new FichaError("Las cajas y las sueltas no pueden ser negativas");
  }
  if (cajas > 0 && (input.unidadesPorCaja == null || !(input.unidadesPorCaja > 0))) {
    throw new FichaError("Para convertir cajas hace falta la presentación, con sus unidades");
  }
  return redondear(cajas * (input.unidadesPorCaja ?? 0) + sueltas, 3);
}

export function cerrarConteo(teorica: number | null, contada: number): { existencia: number; diferencia: number; teorica: number } {
  const base = teorica ?? 0;
  return { existencia: redondear(contada, 3), diferencia: redondear(contada - base, 3), teorica: base };
}

/**
 * Reenviar el mismo delta no mueve la existencia. Si la cantidad cambió, se reemplaza el delta
 * y la existencia queda en lo que habría sido con la cantidad nueva.
 */
export function aplicarDelta(
  stock: number | null,
  previo: { cantidad: number } | null,
  delta: number
): { estado: "crear" | "igual" | "reemplazar"; stock: number | null } {
  if (previo && Math.abs(previo.cantidad - delta) < 0.0005) {
    return { estado: "igual", stock };
  }
  const baseStock = stock ?? 0;
  const base = previo ? baseStock - previo.cantidad : baseStock;
  return { estado: previo ? "reemplazar" : "crear", stock: redondear(base + delta, 3) };
}

/** La existencia guardada es la suma de las cantidades de los movimientos. */
export function existenciaDeMovimientos(cantidades: readonly number[]): number {
  return redondear(
    cantidades.reduce((total, cantidad) => total + cantidad, 0),
    3
  );
}

/** Instantes de Postgres (`2026-12-11 17:03:28+00`) y de ISO. */
export function parseInstante(value: string): number {
  const recortado = value.trim();
  if (!recortado) {
    return Number.NaN;
  }
  const conT = recortado.includes("T") ? recortado : recortado.replace(" ", "T");
  const conZona = /[+-]\d{2}$/.test(conT) ? `${conT}:00` : conT;
  return Date.parse(conZona);
}

export type MovimientoLibro = {
  id: string;
  tipo?: string;
  cantidad: number;
  cantidadFijada?: number | null;
  ocurridoEn: string;
};

/** Stock teórico hasta una hora: suma los movimientos ocurridos en ese momento o antes. */
export function teoricaAlMomento(
  movimientos: readonly { cantidad: number; ocurridoEn: string; id?: string }[],
  hasta: string,
  excluirId?: string
): number {
  const limite = parseInstante(hasta);
  let suma = 0;
  for (const movimiento of movimientos) {
    if (excluirId && movimiento.id === excluirId) {
      continue;
    }
    const cuando = parseInstante(movimiento.ocurridoEn);
    const entra = !Number.isNaN(limite) && !Number.isNaN(cuando) ? cuando <= limite : movimiento.ocurridoEn <= hasta;
    if (entra) {
      suma += movimiento.cantidad;
    }
  }
  return redondear(suma, 3);
}

/** Delta del conteo para que la suma del libro coincida con lo contado más lo que vino después. */
export function deltaConteoParaFijada(
  movimientos: readonly { cantidad: number; ocurridoEn: string; id?: string }[],
  conteo: { id: string; ocurridoEn: string; fijada: number }
): number {
  return redondear(conteo.fijada - teoricaAlMomento(movimientos, conteo.ocurridoEn, conteo.id), 3);
}

/** Último conteo (cantidad fijada) más los movimientos posteriores. Es el stock real si el conteo es un ancla. */
export function existenciaDesdeUltimoConteo(movimientos: readonly MovimientoLibro[]): number {
  const conteos = movimientos.filter((item) => item.tipo === "conteo" && item.cantidadFijada != null);
  if (!conteos.length) {
    return existenciaDeMovimientos(movimientos.map((item) => item.cantidad));
  }
  const ultimo = conteos.reduce((mejor, item) => {
    const a = parseInstante(mejor.ocurridoEn);
    const b = parseInstante(item.ocurridoEn);
    if (Number.isNaN(a) || Number.isNaN(b)) {
      return item.ocurridoEn >= mejor.ocurridoEn ? item : mejor;
    }
    return b >= a ? item : mejor;
  });
  const limite = parseInstante(ultimo.ocurridoEn);
  const posteriores = movimientos.filter((item) => {
    if (item.id === ultimo.id) {
      return false;
    }
    const cuando = parseInstante(item.ocurridoEn);
    return Number.isNaN(limite) || Number.isNaN(cuando) ? item.ocurridoEn > ultimo.ocurridoEn : cuando > limite;
  });
  return redondear((ultimo.cantidadFijada ?? 0) + existenciaDeMovimientos(posteriores.map((item) => item.cantidad)), 3);
}

/**
 * La ficha sigue al libro. Si el movimiento ya está escrito, un valor viejo de la ficha no se reutiliza
 * (si se reenvía la misma recepción/venta y la ficha no se actualizó, hay que leer la suma).
 */
export function existenciaFichaTrasEscritura(ficha: number | null, suma: number, movimientoYaEnLibro: boolean): number {
  return movimientoYaEnLibro ? suma : (ficha ?? suma);
}

export type RecepcionStock = {
  mueve: boolean;
  unidades: number;
  motivo: "Sin ligar" | "Sin presentación" | null;
};

/**
 * Unidades de venta que entran al stock: cantidad comprada × unidades de la presentación.
 * Si la recepción es parcial, se prorratea. Si la línea ya trae unidades de venta, mueve esas
 * aunque el catálogo no tenga presentación de compra. Sin producto, o sin unidades ni presentación, no mueve.
 */
export function unidadesDeRecepcion(input: {
  productoId: string | null;
  cantidadComprada: number | null;
  unidadesTotales: number | null;
  cantidadRecibida: number | null;
  unidadesPresentacion: number | null;
}): RecepcionStock {
  if (!input.productoId) {
    return { mueve: false, unidades: 0, motivo: "Sin ligar" };
  }
  const packs = input.cantidadComprada;
  const presentacion = input.unidadesPresentacion != null && input.unidadesPresentacion > 0 ? input.unidadesPresentacion : null;
  if (presentacion && packs != null) {
    let fraccion = 1;
    if (input.unidadesTotales != null && input.unidadesTotales > 0 && input.cantidadRecibida != null) {
      fraccion = Math.min(1, Math.max(0, input.cantidadRecibida / input.unidadesTotales));
    } else if (input.cantidadRecibida != null && packs > 0) {
      fraccion = Math.min(1, Math.max(0, input.cantidadRecibida / packs));
    }
    return { mueve: true, unidades: redondear(packs * presentacion * fraccion, 3), motivo: null };
  }
  if (input.unidadesTotales != null && input.unidadesTotales > 0) {
    return { mueve: true, unidades: redondear(input.cantidadRecibida ?? input.unidadesTotales, 3), motivo: null };
  }
  if (presentacion && input.cantidadRecibida != null) {
    return { mueve: true, unidades: redondear(input.cantidadRecibida, 3), motivo: null };
  }
  if (packs == null && input.cantidadRecibida != null) {
    return { mueve: true, unidades: redondear(input.cantidadRecibida, 3), motivo: null };
  }
  return { mueve: false, unidades: 0, motivo: "Sin presentación" };
}

export type ConteoDecision = {
  aplica: boolean;
  contada: number | null;
  diferencia: number | null;
  motivo: "No contado" | "Falta el anaquel" | "Falta el depósito" | null;
};

/** null no se contó. 0 se contó y no hay. Hace falta anaquel y depósito para ajustar. */
export function diferenciaConteo(input: { teorica: number; anaquel: number | null; deposito: number | null }): ConteoDecision {
  if (input.anaquel == null && input.deposito == null) {
    return { aplica: false, contada: null, diferencia: null, motivo: "No contado" };
  }
  if (input.anaquel == null) {
    return { aplica: false, contada: null, diferencia: null, motivo: "Falta el anaquel" };
  }
  if (input.deposito == null) {
    return { aplica: false, contada: null, diferencia: null, motivo: "Falta el depósito" };
  }
  const contada = redondear(input.anaquel + input.deposito, 3);
  return { aplica: true, contada, diferencia: redondear(contada - input.teorica, 3), motivo: null };
}

export type LineaConteoEntrada = {
  productoId: string;
  anaquel: number | null;
  deposito: number | null;
};

function cantidadContada(value: unknown, campo: string): number | null {
  if (value == null || value === "") {
    return null;
  }
  const number = typeof value === "number" ? value : typeof value === "string" && value.trim() ? Number(value) : Number.NaN;
  if (!Number.isFinite(number) || number < 0) {
    throw new FichaError(`${campo} tiene que ser cero o más. Null si no se contó`);
  }
  return redondear(number, 3);
}

export function leerLineasConteo(value: unknown): LineaConteoEntrada[] {
  if (value == null) {
    return [];
  }
  if (!Array.isArray(value)) {
    throw new FichaError("Las líneas del conteo tienen que ser una lista");
  }
  const lineas: LineaConteoEntrada[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") {
      throw new FichaError("Cada línea del conteo necesita productoId");
    }
    const row = item as Record<string, unknown>;
    const productoId = typeof row.productoId === "string" ? row.productoId.trim() : typeof row.producto === "string" ? row.producto.trim() : "";
    if (!productoId) {
      throw new FichaError("Cada línea del conteo necesita productoId");
    }
    lineas.push({
      productoId,
      anaquel: cantidadContada(row.anaquel ?? row.cantidadAnaquel, "El anaquel"),
      deposito: cantidadContada(row.deposito ?? row.depósito ?? row.cantidadDeposito, "El depósito"),
    });
  }
  return lineas;
}

/** Fecha y hora del conteo. Sin zona, se lee en America/Santo_Domingo. */
export function leerInstante(value: unknown): string | null {
  if (value == null || value === "") {
    return null;
  }
  if (typeof value !== "string" || !value.trim()) {
    throw new FichaError("La fecha del conteo tiene que ser una fecha y hora");
  }
  const texto = value.trim();
  const conZona = /^\d{4}-\d{2}-\d{2}[ T]\d{2}:\d{2}/.test(texto) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(texto) ? `${texto.replace(" ", "T")}-04:00` : texto;
  const ms = Date.parse(conZona);
  if (Number.isNaN(ms)) {
    throw new FichaError("La fecha del conteo tiene que ser una fecha y hora");
  }
  return new Date(ms).toISOString();
}

export function deltaMovimiento(tipo: TipoMovimiento, cantidad: number, sentido: "entrada" | "salida" = "entrada"): number {
  const absoluta = Math.abs(cantidad);
  if (tipo === "recepcion") {
    return absoluta;
  }
  if (tipo === "venta" || tipo === "merma" || tipo === "consumo_interno") {
    return -absoluta;
  }
  if (tipo === "devolucion") {
    return sentido === "salida" ? -absoluta : absoluta;
  }
  return 0;
}

export function lineaRestaStock(linea: { productId: string | null; match: string }): boolean {
  return Boolean(linea.productId) && linea.match === "match";
}

export type SugeridoLinea = {
  cajas: number | null;
  unidades: number | null;
  velocidadDiaria: number;
  ultimoCosto: number | null;
  motivo: string | null;
};

/** El múltiplo escrito en el producto gana; si no hay, se usa la presentación de compra. */
export function unidadesDePedido(multiplo: number | null, unidadesPresentacion: number | null): number | null {
  if (multiplo != null && multiplo > 0) {
    return multiplo;
  }
  if (unidadesPresentacion != null && unidadesPresentacion > 0) {
    return unidadesPresentacion;
  }
  return null;
}

/** Máximo menos existencia, redondeado hacia arriba a la presentación de compra. */
export function sugerirCantidad(input: {
  maximo: number | null;
  existencia: number | null;
  unidadesPorCaja: number | null;
  ultimoCosto: number | null;
  unidadesVendidas28: number;
}): SugeridoLinea {
  const velocidadDiaria = redondear(Math.max(0, input.unidadesVendidas28) / 28, 4);
  const ultimoCosto = input.ultimoCosto;
  const coberturaDias = 7;
  const objetivo =
    input.maximo == null ? redondear(velocidadDiaria * coberturaDias, 3) : input.maximo;
  const falta = Math.max(0, objetivo - (input.existencia ?? 0));
  const motivoSinMaximo = input.maximo == null ? "Sin máximo: 7 días de venta" : null;
  if (input.maximo == null && velocidadDiaria <= 0) {
    return { cajas: null, unidades: null, velocidadDiaria, ultimoCosto, motivo: "Sin máximo" };
  }
  if (input.unidadesPorCaja != null && input.unidadesPorCaja > 0) {
    const cajas = falta === 0 ? 0 : Math.ceil(falta / input.unidadesPorCaja - 1e-9);
    return {
      cajas,
      unidades: redondear(cajas * input.unidadesPorCaja, 3),
      velocidadDiaria,
      ultimoCosto,
      motivo: motivoSinMaximo,
    };
  }
  return {
    cajas: null,
    unidades: falta === 0 ? 0 : Math.ceil(falta - 1e-9),
    velocidadDiaria,
    ultimoCosto,
    motivo: motivoSinMaximo ?? "Sin presentación de compra",
  };
}

export function interpretarLineaConocida(input: {
  descripcion: string;
  alias: string[];
  unidadesEmpaque: number | null;
  presentacion: FacturaPresentacion | null;
  cantidadComprada: number | null;
  costoPorPresentacion: number | null;
  unidadesEnLinea: number | null;
}): {
  ligada: boolean;
  pregunta: boolean;
  unidadesPorPresentacion: number | null;
  unidadesTotales: number | null;
  costoUnitario: number | null;
} {
  const norm = normalizarDescripcion(input.descripcion);
  const ligada = Boolean(norm && input.alias.includes(norm));
  if (!ligada) {
    return {
      ligada: false,
      pregunta: true,
      unidadesPorPresentacion: input.unidadesEnLinea,
      unidadesTotales: null,
      costoUnitario: null,
    };
  }
  const conocidas = input.unidadesEnLinea ?? input.unidadesEmpaque;
  if (conocidas == null) {
    return { ligada: true, pregunta: true, unidadesPorPresentacion: null, unidadesTotales: null, costoUnitario: null };
  }
  const resuelto = resolverUnidades({
    presentacion: input.presentacion ?? "caja",
    cantidadComprada: input.cantidadComprada,
    unidadesPorPresentacion: conocidas,
    unidadesTotales: null,
    costoPorPresentacion: input.costoPorPresentacion,
    costoUnitario: null,
  });
  return {
    ligada: true,
    pregunta: false,
    unidadesPorPresentacion: resuelto.unidadesPorPresentacion,
    unidadesTotales: resuelto.unidadesTotales,
    costoUnitario: resuelto.costoUnitario,
  };
}

export function restarDias(fecha: string, dias: number): string {
  const [year, month, day] = fecha.split("-").map((part) => Number(part));
  const date = new Date(Date.UTC(year, month - 1, day));
  date.setUTCDate(date.getUTCDate() - dias);
  return date.toISOString().slice(0, 10);
}

export function estadoPedidoSiguiente(actual: EstadoPedido, pedido: EstadoPedido, actor: string): EstadoPedido {
  if (pedido === "aprobado") {
    if (!puedeAprobarPedido(actor)) {
      throw new FichaError("Un bot no puede aprobar un pedido. Lo aprueba una persona en el panel", 403);
    }
    if (actual !== "borrador") {
      throw new FichaError("Solo se aprueba un pedido en borrador");
    }
    return "aprobado";
  }
  if (pedido === actual) {
    return actual;
  }
  if (pedido === "enviado" && actual !== "aprobado") {
    throw new FichaError("El pedido se envía después de que una persona lo apruebe");
  }
  if (pedido === "recibido" && actual !== "enviado" && actual !== "aprobado") {
    throw new FichaError("El pedido se marca recibido después de aprobarlo");
  }
  if (pedido === "borrador" && actual !== "borrador") {
    throw new FichaError("Un pedido aprobado no vuelve a borrador");
  }
  return pedido;
}

export const FICHAS_AGENT_ENDPOINTS = [
  {
    method: "GET",
    path: "/api/agent/catalogo/{id-o-codigoOdoo}",
    describe:
      "Ficha del producto: contenido, unidadContenido, formaVenta, notas, códigos de barras (unidad, empaque o caja), fotos, presentaciones, proveedores (alias, código, presentación de compra, último costo sin ITBIS), mínimo, máximo, punto de reorden y existencia. stock es la suma de los movimientos, en unidades de venta. Si no hay ninguno, es null.",
  },
  {
    method: "PATCH",
    path: "/api/agent/catalogo/{id-o-codigoOdoo}",
    describe:
      "Rodrigo o Phillip cambian solo los campos enviados. codigoOdoo se puede corregir; si ya está en otro producto, responde 409. contenido y unidadContenido (ml, L, g, kg, oz, lb o unidades) van juntos. formaVenta: unidad, peso o granel. codigosBarras reemplaza los adicionales: [{ codigo, tipo: unidad|empaque|caja, presentacionId }]. Un código de caja apunta a una presentación. notas, minimo, maximo, multiploPedido (unidades por caja, mayor que cero), puntoReorden y fuente (manual o calculado). También nombre, precio, categoria, marca, codigoBarras, costo (sin ITBIS) y tasaItbis (0, 16 o 18). Queda el historial y se emite producto.actualizado.",
  },
  {
    method: "GET",
    path: "/api/agent/catalogo/{id-o-codigoOdoo}/fotos",
    describe: "Fotos del producto: id, tipo (frente, codigo, empaque o estante), fecha y la ruta para descargarla.",
  },
  {
    method: "POST",
    path: "/api/agent/catalogo/{id-o-codigoOdoo}/fotos",
    describe:
      "Rodrigo o Phillip suben una foto. JSON: tipo, fecha (YYYY-MM-DD) y base64. Multipart: el archivo en foto y tipo y fecha como texto. JPG, PNG o WebP, hasta 4 MB. La misma foto no se duplica: responde duplicada true.",
  },
  {
    method: "GET",
    path: "/api/agent/catalogo/{id-o-codigoOdoo}/fotos/{fotoId}",
    describe: "Descarga la foto. JPG, PNG o WebP. La misma ruta sirve para verla en la ficha.",
  },
  {
    method: "DELETE",
    path: "/api/agent/catalogo/{id}/fotos/{fotoId}",
    describe: "Rodrigo o Phillip borran una foto de la ficha del catálogo. No toca la galería interna ni la foto pública de la tienda si es otra imagen.",
  },
  {
    method: "PATCH",
    path: "/api/agent/presentaciones/{id}",
    describe:
      "Rodrigo o Phillip corrigen unidades, presentacion, proveedorId, codigoBarras, fuente (conteo, factura, proveedor o persona), confirmadoPor, confirmadoEn y esPresentacionCompra. Solo los campos enviados. Si es la presentación de compra de ese proveedor, la próxima factura sin unidades la usa sola.",
  },
  {
    method: "DELETE",
    path: "/api/agent/presentaciones/{id}",
    describe: "Rodrigo o Phillip quitan una presentación. Queda en el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/producto-proveedor?productoId=&proveedorId=",
    describe:
      "Relación producto-proveedor: principal, codigoProveedor, descripcionesFactura (los alias de la factura), presentacionCompraId, ultimoCosto sin ITBIS, ultimaCompraEn y activo. Es la misma tabla que aprende el ligue de una factura.",
  },
  {
    method: "POST",
    path: "/api/agent/producto-proveedor",
    describe:
      "Rodrigo o Phillip crean o completan la relación. JSON: productoId, proveedorId, principal, codigoProveedor, descripcionesFactura (lista de alias; se pueden sembrar antes de que llegue la factura), presentacionCompraId y activo. Si el par ya existe, se actualiza y no se duplica.",
  },
  {
    method: "PATCH",
    path: "/api/agent/producto-proveedor/{id}",
    describe: "Corrige solo los campos enviados de esa relación. Las descripciones nuevas se suman a los alias que ya aprenden las facturas.",
  },
  {
    method: "DELETE",
    path: "/api/agent/producto-proveedor/{id}",
    describe: "Quita la relación y sus alias para ese proveedor. Queda en el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/proveedores/{id}",
    describe:
      "Ficha del proveedor: datos, calendario (diasPedido, diasEntrega, leadTimeDias, frecuenciaDias, canalPedido lista de whatsapp/visita/llamada/portal, pedidoMinimoMonto en RD$, pedidoMinimoCajas, pedidoMinimo alias del monto, entregaFacturaConsolidada), contactos y empaques. Las notas van completas, máximo 8000; si pasan, 400. El teléfono y el WhatsApp de un contacto solo los ven Rodrigo y Phillip.",
  },
  {
    method: "PATCH",
    path: "/api/agent/proveedores/{id}",
    describe:
      "Rodrigo edita solo los campos enviados: nombre, rnc, tieneCredito, diasCredito, formaPago, notas (máximo 8000; si pasan, 400), diasPedido, diasEntrega, leadTimeDias, frecuenciaDias, canalPedido (uno o varios: whatsapp, visita, llamada o portal), pedidoMinimoMonto (RD$), pedidoMinimoCajas y entregaFacturaConsolidada. pedidoMinimo sigue siendo alias del monto. Queda el historial y se emite proveedor.actualizado.",
  },
  {
    method: "GET",
    path: "/api/agent/proveedores/{id}/contactos",
    describe: "Contactos del proveedor. nombre, rol (vendedor, supervisor, cobros o despacho), lineasMarcas y principal. Teléfono y WhatsApp solo para Rodrigo y Phillip.",
  },
  {
    method: "POST",
    path: "/api/agent/proveedores/{id}/contactos",
    describe: "Rodrigo agrega un contacto: nombre, telefono, whatsapp, rol, lineasMarcas y principal.",
  },
  {
    method: "PATCH",
    path: "/api/agent/proveedores/{id}/contactos/{contactoId}",
    describe: "Rodrigo corrige un contacto. Solo cambia los campos enviados: nombre, telefono, whatsapp, rol, lineasMarcas o principal.",
  },
  {
    method: "DELETE",
    path: "/api/agent/proveedores/{id}/contactos/{contactoId}",
    describe: "Rodrigo quita un contacto. El teléfono deja de verse en la ficha del proveedor.",
  },
  {
    method: "POST",
    path: "/api/agent/inventario/conteos",
    describe:
      "Rodrigo o Iris abren un conteo. JSON opcional: notas, contadoEn (fecha y hora; sin zona se lee en Santo Domingo) y lineas [{ productoId, anaquel, deposito }]. Null en anaquel o depósito significa que no se contó; 0 significa que se contó y no hay. Responde el preview de la diferencia contra el stock teórico a esa hora y no lo aplica. Para aplicarlo, cierra el conteo. Iris escribe actor iris en el historial.",
  },
  {
    method: "GET",
    path: "/api/agent/inventario/conteos?estado=",
    describe:
      "Lista los conteos, los más recientes primero. estado puede ser abierta o cerrada. Cada uno trae quién lo abrió, la hora del conteo y si ya se aplicó.",
  },
  {
    method: "GET",
    path: "/api/agent/inventario/conteos/{id}",
    describe:
      "Un conteo con el preview de las diferencias contra el stock teórico a esa hora. No lo aplica. Las líneas sin anaquel o sin depósito salen como pendientes.",
  },
  {
    method: "POST",
    path: "/api/agent/inventario/conteos/{id}/lineas",
    describe:
      "Rodrigo o Iris registran una línea: productoId y ubicacion (anaquel, deposito, almacen, gondola o nevera). En anaquel y depósito la cantidad puede ir null (no se contó) o 0 (se contó y no hay). También vale cantidad en unidades, o cajas con presentacionId más sueltas. fotoId o fotoBase64 son opcionales. contadoPor es quién contó. La misma ubicación del mismo producto se actualiza, no se duplica. Iris queda como actor iris.",
  },
  {
    method: "POST",
    path: "/api/agent/inventario/conteos/{id}/cerrar",
    describe:
      "Rodrigo aplica el conteo. Iris también, pero solo con aprobadoPor: \"gonzalo\" y un motivo. Por cada producto con anaquel y depósito genera un ajuste por la diferencia contra el stock teórico a la hora del conteo; las ventas posteriores siguen restando. Si falta anaquel o depósito, no mueve stock y queda en pendientes. Repetir el cierre no crea otro ajuste.",
  },
  {
    method: "GET",
    path: "/api/agent/inventario/existencias?q=&proveedorId=&bajoMinimo=true&cursor=&limit=",
    describe:
      "Existencia actual en unidades de venta, que es la suma de los movimientos. Trae la fecha del último conteo y los movimientos desde ese conteo. bajoMinimo=true deja los que están bajo su mínimo. Sin movimientos, la existencia es null. cursor es el último id de la página anterior; limit (default 200, máximo 500). nextCursor sigue hasta null; no se corta en 200.",
  },
  {
    method: "GET",
    path: "/api/agent/inventario/movimientos?producto=&desde=&hasta=&tipo=",
    describe:
      "Historial de movimientos: conteo, ajuste, recepcion, venta, merma, consumoInterno y devolucion. producto o productoId filtra un producto. tipo filtra uno. desde y hasta son YYYY-MM-DD. Cada uno trae fecha, origen, actor y nota. La existencia es la suma de estas cantidades.",
  },
  {
    method: "GET",
    path: "/api/agent/inventario/pendientes",
    describe:
      "Líneas de factura ya confirmadas que no movieron stock: sin producto ligado o sin presentación (ni la del proveedor ni una general). No suman existencia hasta que se completen.",
  },
  {
    method: "POST",
    path: "/api/agent/inventario/movimientos",
    describe:
      "Rodrigo registra merma, consumoInterno, devolucion o ajuste. cantidad es en unidades de venta. ajuste fija la existencia. devolucion entra, salvo sentido salida (regresa al proveedor). idempotencia evita un doble envío. Una venta sin cruce al catálogo no se resta por aquí.",
  },
  {
    method: "GET",
    path: "/api/agent/pedidos/sugerido?proveedorId=&fecha=",
    describe:
      "Para cada producto activo de ese proveedor: cajas (máximo menos existencia, hacia arriba a la presentación de compra), unidades, ultimoCosto sin ITBIS y velocidadDiaria de los últimos 28 días. fecha es el día de corte, YYYY-MM-DD.",
  },
  {
    method: "GET",
    path: "/api/agent/pedidos?proveedorId=&estado=",
    describe: "Pedidos de compra. estado: borrador, aprobado, enviado o recibido. aprobadoPor es una persona; un bot no aparece ahí.",
  },
  {
    method: "POST",
    path: "/api/agent/pedidos",
    describe:
      "Rodrigo guarda un borrador. JSON: proveedorId, fecha, notas y lineas [{ productoId, cajas, unidades }]. Sin lineas, arma el borrador con el sugerido de ese proveedor (solo lo que hace falta). Un bot no puede mandar estado aprobado.",
  },
  {
    method: "GET",
    path: "/api/agent/pedidos/{id}",
    describe: "Un pedido de compra con sus líneas: cajas, unidades, último costo sin ITBIS y quién lo aprobó, si ya lo hizo una persona.",
  },
  {
    method: "PATCH",
    path: "/api/agent/pedidos/{id}",
    describe:
      "Rodrigo edita notas o las líneas mientras está en borrador, o pasa a enviado o recibido después de la aprobación. estado aprobado responde 403: lo aprueba una persona en el panel.",
  },
] as const;
