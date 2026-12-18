import { NextRequest, NextResponse } from "next/server";
import { AGENT_EVENT_TYPES } from "@/lib/agent-events";
import { agentRolFromRequest, requireAgentApi } from "@/lib/agent-auth";
import { CONSULTAS_MILES } from "@/lib/miles-domain";
import { MILES_AGENT_ENDPOINTS, MILES_BASE_URL, MILES_LIMITES, MILES_NOTA_APEX } from "@/lib/miles-api";
import { EXPANSION_AGENT_ENDPOINTS } from "@/lib/expansion-shared";
import { FACTURAS_AGENT_ENDPOINTS } from "@/lib/facturas-shared";
import { FICHAS_AGENT_ENDPOINTS } from "@/lib/fichas-shared";
import { DUPLICADOS_AGENT_ENDPOINTS } from "@/lib/duplicados-shared";
import { FOTOS_INTERNAS_AGENT_ENDPOINTS } from "@/lib/fotos-internas-shared";
import { HECHOS_AGENT_ENDPOINTS } from "@/lib/hechos-shared";
import { HECHOS_NEGOCIO_AGENT_ENDPOINTS } from "@/lib/hechos-negocio-shared";
import { CATALOGO_EXTERNO_AGENT_ENDPOINTS } from "@/lib/catalogo-externo-shared";
import { LEGAL_AGENT_ENDPOINTS, RRHH_AGENT_ENDPOINTS } from "@/lib/rrhh-agent-shared";
import { OPERACION_AGENT_ENDPOINTS } from "@/lib/operacion-shared";
import { POS_AGENT_ENDPOINTS } from "@/lib/pos-domain";
import { ESCRITURA_AGENT_ENDPOINTS } from "@/lib/agent-escritura-shared";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  const denied = await requireAgentApi(request);
  if (denied) {
    return denied;
  }
  const rol = await agentRolFromRequest(request);
  if (rol === "miles") {
    return NextResponse.json({
      version: 1,
      agente: "Miles — Analista Comercial",
      auth: "Authorization: Bearer <token de Miles>",
      baseUrl: MILES_BASE_URL,
      nota: `Este token solo ve las funciones de Miles. No escribe ventas, costos, precios, inventario ni decisiones humanas. ${MILES_NOTA_APEX}`,
      consultas: CONSULTAS_MILES,
      limites: MILES_LIMITES,
      endpoints: [...MILES_AGENT_ENDPOINTS, ...HECHOS_AGENT_ENDPOINTS],
    });
  }

  return NextResponse.json({
    version: 1,
    baseUrl: MILES_BASE_URL,
    auth: "Authorization: Bearer <AGENT_API_TOKEN>",
    webhook: {
      configurado: Boolean(process.env.AGENT_WEBHOOK_URL?.trim()),
      firmado: (process.env.AGENT_WEBHOOK_SECRET?.trim().length ?? 0) >= 16 && Boolean(process.env.AGENT_WEBHOOK_KEY?.trim()) && Boolean(process.env.AGENT_WEBHOOK_URL?.trim()),
      firma: "Todos los eventos salen con el header X-Quick-Signature: t=<unix>,v1=<hex>. v1 es HMAC-SHA256 de `${timestamp}.${body}` con AGENT_WEBHOOK_SECRET (mínimo 16 caracteres). El secreto vive en el servidor y esta respuesta no lo incluye. El POST también manda Authorization: Bearer <AGENT_WEBHOOK_KEY>, distinta del secreto de la firma. Si el secreto no está, el evento no se envía.",
      eventos: [...AGENT_EVENT_TYPES],
    },
    nota: `Ventas, compras, caja, catálogo y contable no incluyen teléfonos, direcciones ni chats de clientes. Los teléfonos de un contacto de proveedor solo salen en /api/agent/proveedores, y solo los ven Rodrigo y Phillip. Expansión sí incluye teléfono y correo de brokers y desarrolladores: ese directorio es el CRM. stock del catálogo es la existencia en unidades de venta, la suma de los movimientos; si no hay ninguno, es null. Una recepción confirmada suma cantidad por las unidades de la presentación, y un conteo ajusta la diferencia a esa hora. GET /api/agent/contexto junta ficha, stock, alias, fotos internas, hechos, el catálogo externo del proveedor y los hechos de negocio; lee y no mueve stock ni aprueba pedidos. POST de compras registra una factura con RNC, NCF y captura. POST de facturas guarda lo que Phillip lee, incluida la foto original. Rodrigo escribe todo: fichas, proveedores, inventario, pedidos, caja, banco, cierre, RRHH, nómina y la bóveda legal. Phillip escribe fichas, presentaciones, alias y el catálogo externo del proveedor, y lee el resto. Iris lee catálogo e inventario, abre conteos y decisiones, sube fotos internas y anota hechos de negocio; para cerrar un conteo manda aprobadoPor gonzalo. Iris no borra compras, no toca caja ni banco y no aprueba pedidos. Un bot no aprueba pedidos: lo hace una persona en el panel. Cada bot escribe con su token: Boris solo verifica, Fred solo concilia, Hans publica asientos, Robert los estados y Troy aprueba el cierre. AGENT_API_TOKEN sigue pudiendo leer. Las fotos internas de un producto son solo de referencia: cualquier token de agente puede subirlas, listarlas y borrarlas, y no cambian la foto del catálogo ni la ficha ni salen en la tienda. POST y PATCH de expansión crean y mueven el pipeline. ${MILES_NOTA_APEX}`,
    endpoints: [
      { method: "GET", path: "/api/agent/metas?fecha=YYYY-MM-DD", describe: "Meta del día (la misma que Hoy) y la venta de esa fecha, en cuanto está guardada. Trae metaAcumulada a la fecha y deficit (meta acumulada menos ventas; positivo si va por debajo). Con mes=YYYY-MM devuelve cada día del mes y el acumulado hasta hoy." },
      { method: "GET", path: "/api/agent/ventas?fecha=YYYY-MM-DD", describe: "Ventas diarias de un día, o from y to (máximo 93 días)" },
      { method: "GET", path: "/api/agent/compras?from=YYYY-MM-DD&to=YYYY-MM-DD", describe: "Facturas con fecha en el rango, incluyendo rnc, ncf y tieneCaptura" },
      { method: "POST", path: "/api/agent/compras", describe: "Registra una factura. JSON o multipart: proveedorNombre o proveedorId, monto, fecha, rnc, ncf y captura (archivo o capturaBase64). JPG, PNG, WebP o PDF, máximo 4 MB." },
      { method: "GET", path: "/api/agent/compras/{id}", describe: "Una compra, con medio de pago, movimiento y el historial de quién cambió qué." },
      { method: "PATCH", path: "/api/agent/compras/{id}", describe: "Rodrigo corrige monto, ncf, rnc, fecha o proveedor (proveedorId o proveedorNombre). Para marcarla pagada manda pagado true, medio (caja chica, caja fuerte o transferencia), pagadoEn y ledgerId (salida de caja) o movimientoId (débito del banco). Queda quién cambió cada campo." },
      { method: "GET", path: "/api/agent/compras/{id}/captura", describe: "Descarga la captura de esa factura" },
      { method: "GET", path: "/api/agent/proveedores?q=", describe: "Proveedores con RNC, empaques, calendario, contactos y notas completas (máximo 8000). q busca por nombre o RNC. El teléfono y el WhatsApp de un contacto solo los ven Rodrigo y Phillip." },
      { method: "POST", path: "/api/agent/proveedores", describe: "Rodrigo crea un proveedor sin pasar por el panel. JSON: nombre, rnc, tieneCredito, diasCredito, formaPago (efectivo, transferencia o mixto) y notas (máximo 8000; si pasan, 400)." },
      { method: "GET", path: "/api/agent/caja?fecha=YYYY-MM-DD", describe: "Turnos y ledger del rango. Cada turno trae tipo (pos o disashop). reportadoEfectivo es el efectivo total en RD$, con el USD incluido a tasaUsdDop; reportadoUsd va aparte." },
      { method: "GET", path: "/api/agent/catalogo?cursor=&q=", describe: "Productos de a 100. Cada uno trae tasaItbis y tasa_itbis (0, 16 o 18; el precio ya incluye ese ITBIS). stock es la existencia en unidades de venta si ya hubo conteo o ajuste; si no, es null. La ficha completa está en GET /api/agent/catalogo/{id-o-codigoOdoo}." },
      {
        method: "POST",
        path: "/api/agent/catalogo",
        describe:
          "Rodrigo importa productos al catálogo. Multipart: archivo (.xlsx o .csv, el export de Odoo sirve). JSON: productos: [{ codigo, nombre, precio, categoria, marca, codigoBarras, costo, tasaItbis }], o csv, o base64 con nombre. codigo (Odoo), nombre, precio y categoria son obligatorios; costo y tasaItbis son opcionales. Si el código ya existe, se actualiza. Un costo se guarda como costo manual del producto, con fuente odoo y la fecha; si no viene, ese costo no se toca. tasaItbis solo acepta 0, 16 o 18: si viene, actualiza la tasa del producto; si no viene, la tasa actual no se toca. Otro valor responde 400 e indica el producto. Sin confirmar: true solo responde qué cambiaría (nuevos, actualizados con sus cambios, invalidos con la razón); con confirmar: true lo guarda. Nunca borra productos.",
      },
      { method: "GET", path: "/api/agent/contable?mes=YYYY-MM", describe: "Paquete contable del mes, con líneas y comprobaciones" },
      ...POS_AGENT_ENDPOINTS,
      ...FACTURAS_AGENT_ENDPOINTS,
      ...OPERACION_AGENT_ENDPOINTS,
      ...EXPANSION_AGENT_ENDPOINTS,
      ...FICHAS_AGENT_ENDPOINTS,
      ...FOTOS_INTERNAS_AGENT_ENDPOINTS,
      ...DUPLICADOS_AGENT_ENDPOINTS,
      ...HECHOS_AGENT_ENDPOINTS,
      ...HECHOS_NEGOCIO_AGENT_ENDPOINTS,
      ...CATALOGO_EXTERNO_AGENT_ENDPOINTS,
      ...RRHH_AGENT_ENDPOINTS,
      ...LEGAL_AGENT_ENDPOINTS,
      ...ESCRITURA_AGENT_ENDPOINTS,
    ],
  });
}
