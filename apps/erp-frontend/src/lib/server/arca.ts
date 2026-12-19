import { and, desc, eq, sql } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError } from './catalog';
import { env } from './env';
import { reportEvent } from './observability';
import { extractSafeErrorCode } from '$lib/observability-sanitize';

export const OrderNotInvoiceableError = (orderId: string) =>
  new BusinessError(`El pedido ${orderId} no puede facturarse (estado inválido).`, 400, 'ORDER_NOT_INVOICEABLE');

const TIPO_COMPROBANTE_FACTURA_C = 11;
const DOC_TIPO_CONSUMIDOR_FINAL = 99;
const DOC_TIPO_CUIT = 80;
const CONCEPTO_PRODUCTOS = 1;

/** YYYYMMDD en hora local, el formato de fecha de WSFEv1. */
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

type InvoiceRow = typeof schema.invoices.$inferSelect;

/**
 * Inside a sale's own transaction: reserves the invoice as PENDING so a retry of the same
 * sale (clientRequestId replay) knows an emission is owed and waits for it via ensureFacturaC.
 */
export async function reservePendingInvoice(tx: Tx, orderId: string, total: number) {
  await tx.insert(schema.invoices).values({
    orderId,
    type: 'FACTURA_C',
    status: 'PENDING',
    puntoDeVenta: env.ARCA_PUNTO_DE_VENTA,
    cuit: env.ARCA_CUIT,
    importeTotal: String(total),
    isMock: true,
  });
}

/**
 * One transaction per emission, with the order row locked, so two concurrent calls for the
 * same order cannot both emit. A PENDING reservation is resolved in place (ISSUED or ERROR),
 * never duplicated. `idempotent`: an existing ISSUED invoice is returned instead of rejected,
 * an ERROR without a PENDING reservation is returned as is (retrying is a manual action), and
 * with no invoice row at all it returns undefined instead of emitting an unreserved invoice.
 */
async function emit(orderId: string, idempotent: boolean): Promise<InvoiceRow | undefined> {
    return db.transaction(async (tx) => {
      await tx.execute(sql`SELECT ${schema.orders.id} FROM ${schema.orders} WHERE ${schema.orders.id} = ${orderId} FOR UPDATE`);
      const order = await tx.query.orders.findFirst({
        where: eq(schema.orders.id, orderId),
        with: { client: true },
      });
      if (!order) throw OrderNotInvoiceableError(orderId);
      if (order.status === 'CANCELLED' || order.status === 'QUOTE') throw OrderNotInvoiceableError(orderId);

      const existingIssued = await tx.query.invoices.findFirst({
        where: and(eq(schema.invoices.orderId, orderId), eq(schema.invoices.status, 'ISSUED')),
      });
      if (existingIssued && idempotent) return existingIssued;
      if (existingIssued) throw new BusinessError(`Ya existe una factura emitida (ISSUED) para el pedido ${orderId}.`, 409, 'INVOICE_ALREADY_EXISTS');

      const pending = await tx.query.invoices.findFirst({
        where: and(eq(schema.invoices.orderId, orderId), eq(schema.invoices.status, 'PENDING')),
      });
      // Replay-safe path only resolves a reserved PENDING row: an ERROR is returned as is and
      // no row at all means nothing was reserved, so nothing is emitted.
      if (!pending && idempotent) {
        return tx.query.invoices.findFirst({
          where: and(eq(schema.invoices.orderId, orderId), eq(schema.invoices.status, 'ERROR')),
          orderBy: desc(schema.invoices.createdAt),
        });
      }
      // Resolves the reservation in place when there is one; otherwise a new row.
      const save = (values: Omit<typeof schema.invoices.$inferInsert, 'orderId'>, q: Tx = tx) =>
        pending
          ? q.update(schema.invoices).set({ ...values, updatedAt: new Date() }).where(eq(schema.invoices.id, pending.id)).returning()
          : q.insert(schema.invoices).values({ orderId, ...values }).returning();

      const puntoDeVenta = env.ARCA_PUNTO_DE_VENTA;
      const cuit = env.ARCA_CUIT;

      const docTipo =
        order.client.cuit && order.client.cuit !== '00000000000' ? DOC_TIPO_CUIT : DOC_TIPO_CONSUMIDOR_FINAL;
      const docNro = docTipo === DOC_TIPO_CUIT ? parseInt(order.client.cuit!, 10) : 0;

      const importeTotal = Number(order.total);
      const fechaComprobante = formatDate(new Date());

      const [lastInvoice] = await tx
        .select({ max: sql<number | null>`max(${schema.invoices.numero})` })
        .from(schema.invoices)
        .where(
          and(
            eq(schema.invoices.puntoDeVenta, puntoDeVenta),
            eq(schema.invoices.type, 'FACTURA_C'),
            eq(schema.invoices.status, 'ISSUED'),
          ),
        );

      const params = {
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
      const requestPayload = JSON.stringify(params);
      let responsePayload: string | undefined;

      try {
        fakeLastNumber = Math.max(fakeLastNumber, params.ultimoNumero) + 1;
        console.warn(
          `[ARCA FAKE] Emitiendo CAE ficticio para PV ${puntoDeVenta}, comprobante #${fakeLastNumber}, importe $${importeTotal}`,
        );
        const vto = new Date(Date.now() + 10 * 24 * 60 * 60 * 1000);
        const result = {
          cae: `99${Date.now()}${String(fakeLastNumber).padStart(4, '0')}`,
          caeVto: formatDate(vto),
          numero: fakeLastNumber,
          resultado: 'A',
          observaciones: 'CAE generado por adapter fake (desarrollo)',
        };
        responsePayload = JSON.stringify(result);

        const [invoice] = await tx.transaction((sp) => save({
            type: 'FACTURA_C',
            status: 'ISSUED',
            puntoDeVenta,
            numero: result.numero,
            cae: result.cae,
            caeVto: new Date(vto.getFullYear(), vto.getMonth(), vto.getDate()),
            cuit,
            importeTotal: String(importeTotal),
            arcaRequest: requestPayload,
            arcaResponse: responsePayload,
            arcaErrorMsg: null,
            isMock: true,
          }, sp));
        return invoice;
      } catch (err) {
        const errorMsg = err instanceof Error ? err.message : 'Error desconocido';
        console.error(`Error al solicitar CAE para order ${orderId}: ${errorMsg}`);
        reportEvent({ level: 'error', source: 'arca', event: 'invoice_error', errorCode: extractSafeErrorCode(err) });

        const [invoice] = await save({
            type: 'FACTURA_C',
            status: 'ERROR',
            puntoDeVenta,
            cuit,
            importeTotal: String(importeTotal),
            arcaRequest: requestPayload,
            arcaResponse: responsePayload,
            arcaErrorMsg: errorMsg,
            isMock: true,
          });
        return invoice;
      }
    });
}

export const arcaService = {
  /** Manual or first emission: rejects when the order already has an ISSUED invoice. */
  emitFacturaC: (orderId: string) => emit(orderId, false),
  /** Replay-safe: returns ISSUED or last ERROR, emits only a reserved PENDING row, else undefined. */
  ensureFacturaC: (orderId: string) => emit(orderId, true),
};
