import { and, eq, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';
import { env } from './env';

export const OrderNotInvoiceableError = (orderId: string) =>
  new BusinessError(`El pedido ${orderId} no puede facturarse (estado inválido).`, 400, 'ORDER_NOT_INVOICEABLE');

const TIPO_COMPROBANTE_FACTURA_C = 11;
const DOC_TIPO_CONSUMIDOR_FINAL = 99;
const DOC_TIPO_CUIT = 80;
const CONCEPTO_PRODUCTOS = 1;

interface SolicitarCAEParams {
  puntoDeVenta: number;
  tipoComprobante: number;
  concepto: number;
  docTipo: number;
  docNro: number;
  importeTotal: number;
  importeNeto: number;
  fechaComprobante: string;
  ultimoNumero?: number;
}

interface CAEResponse {
  cae: string;
  caeVto: string;
  numero: number;
  resultado: 'A' | 'R';
  observaciones?: string;
}

function formatDate(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}${m}${d}`;
}

/**
 * Facturación ARCA (AFIP) MOCKEADA: emite CAE ficticios secuenciales. El
 * adapter SOAP real (WSAA + WSFEv1 con firma CMS) nunca existió, ni acá ni en
 * el NestJS original. `isMock: true` viaja hasta la fila de Invoice para que un
 * comprobante de prueba no se confunda nunca con uno fiscal.
 */
let fakeLastNumber = 0;

const arcaFakeAdapter = {
  async solicitarCAE(params: SolicitarCAEParams): Promise<CAEResponse> {
    fakeLastNumber = Math.max(fakeLastNumber, params.ultimoNumero ?? 0) + 1;
    const fakeCAE = `99${Date.now()}${String(fakeLastNumber).padStart(4, '0')}`;
    console.warn(
      `[ARCA FAKE] Emitiendo CAE ficticio para PV ${params.puntoDeVenta}, comprobante #${fakeLastNumber}, importe $${params.importeTotal}`,
    );
    return {
      cae: fakeCAE,
      caeVto: formatDate(new Date(Date.now() + 10 * 24 * 60 * 60 * 1000)),
      numero: fakeLastNumber,
      resultado: 'A',
      observaciones: 'CAE generado por adapter fake (desarrollo)',
    };
  },
};

export const arcaService = {
  async emitFacturaC(orderId: string) {
    const order = await db.query.orders.findFirst({
      where: eq(schema.orders.id, orderId),
      with: { client: true },
    });
    if (!order) throw OrderNotInvoiceableError(orderId);
    if (order.status === 'CANCELLED') throw OrderNotInvoiceableError(orderId);

    const existingIssued = await db.query.invoices.findFirst({
      where: and(eq(schema.invoices.orderId, orderId), eq(schema.invoices.status, 'ISSUED')),
    });
    if (existingIssued) throw new BusinessError(`Ya existe una factura emitida (ISSUED) para el pedido ${orderId}.`, 409, 'INVOICE_ALREADY_EXISTS');

    const puntoDeVenta = env.ARCA_PUNTO_DE_VENTA;
    const cuit = env.ARCA_CUIT;

    const docTipo =
      order.client.cuit && order.client.cuit !== '00000000000' ? DOC_TIPO_CUIT : DOC_TIPO_CONSUMIDOR_FINAL;
    const docNro = docTipo === DOC_TIPO_CUIT ? parseInt(order.client.cuit!, 10) : 0;

    const importeTotal = Number(order.total);
    const fechaComprobante = formatDate(new Date());

    const [lastInvoice] = await db
      .select({ max: sql<number | null>`max(${schema.invoices.numero})` })
      .from(schema.invoices)
      .where(
        and(
          eq(schema.invoices.puntoDeVenta, puntoDeVenta),
          eq(schema.invoices.type, 'FACTURA_C'),
          eq(schema.invoices.status, 'ISSUED'),
        ),
      );

    let requestPayload: string | undefined;
    let responsePayload: string | undefined;
    // Con certificados cargados alguien espera comprobantes fiscales reales:
    // cortamos antes de grabar un CAE ficticio como si fuera válido.
    if (env.ARCA_CERT_PATH && env.ARCA_KEY_PATH) {
      throw new Error(
        'ARCA SOAP adapter no está implementado. Requiere certificados ARCA reales y firma CMS (WSAA + WSFEv1).',
      );
    }
    const isMock = true;

    try {
      const params: SolicitarCAEParams = {
        puntoDeVenta,
        tipoComprobante: TIPO_COMPROBANTE_FACTURA_C,
        concepto: CONCEPTO_PRODUCTOS,
        docTipo,
        docNro,
        importeTotal,
        importeNeto: importeTotal,
        fechaComprobante,
        ultimoNumero: lastInvoice?.max ?? 0,
      };
      requestPayload = JSON.stringify(params);

      const result = await arcaFakeAdapter.solicitarCAE(params);
      responsePayload = JSON.stringify(result);

      const status = result.resultado === 'A' ? 'ISSUED' : 'ERROR';
      const caeVto = result.caeVto
        ? new Date(
            parseInt(result.caeVto.substring(0, 4), 10),
            parseInt(result.caeVto.substring(4, 6), 10) - 1,
            parseInt(result.caeVto.substring(6, 8), 10),
          )
        : null;

      const [invoice] = await db
        .insert(schema.invoices)
        .values({
          orderId,
          type: 'FACTURA_C',
          status,
          puntoDeVenta,
          numero: result.numero,
          cae: result.cae,
          caeVto,
          cuit,
          importeTotal: String(importeTotal),
          arcaRequest: requestPayload,
          arcaResponse: responsePayload,
          arcaErrorMsg: result.resultado === 'R' ? result.observaciones : null,
          isMock,
        })
        .returning();
      return invoice;
    } catch (err) {
      const errorMsg = err instanceof Error ? err.message : 'Error desconocido';
      console.error(`Error al solicitar CAE para order ${orderId}: ${errorMsg}`);

      const [invoice] = await db
        .insert(schema.invoices)
        .values({
          orderId,
          type: 'FACTURA_C',
          status: 'ERROR',
          puntoDeVenta,
          cuit,
          importeTotal: String(importeTotal),
          arcaRequest: requestPayload,
          arcaResponse: responsePayload,
          arcaErrorMsg: errorMsg,
          isMock,
        })
        .returning();
      return invoice;
    }
  },
};
