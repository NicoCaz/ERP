import { and, asc, desc, eq, inArray, lt, gte, ne, or, sql } from 'drizzle-orm';
import { db, schema, type DB } from './db';
import { BusinessError } from './catalog';
import { inventoryService } from './inventory';
import { arcaService } from './arca';
import { PaymentMismatchError, PriceNotFoundError } from './orders';
import { barcodeQueryVariants } from '$lib/barcode-query';
import { argentineDayRangeUtc, shouldEmitInvoice } from '$lib/pos-invoicing';

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

export const NoCashSessionOpenError = () =>
  new BusinessError('No hay una sesión de caja abierta. Abrí una sesión antes de vender.', 400, 'NO_CASH_SESSION_OPEN');
export const ConsumidorFinalNotFoundError = () =>
  new BusinessError('No se encontró el cliente Consumidor Final. Ejecutá el seed.', 500, 'CONSUMIDOR_FINAL_NOT_FOUND');

interface PosSaleItem {
  productId?: string;
  quantity: number;
  description?: string;
  unitPrice?: number;
}
const POS_PAYMENT_METHODS = ['CASH', 'CARD', 'QR'] as const;
export type PosPaymentMethod = (typeof POS_PAYMENT_METHODS)[number];

interface PosPayment {
  method: PosPaymentMethod;
  amount: number;
}

const InvalidPaymentMethodError = (method: unknown) =>
  new BusinessError(`Medio de cobro invalido: ${String(method)}.`, 400, 'INVALID_PAYMENT_METHOD');

/** El body llega del navegador: no se inserta un metodo sin validar contra el enum. */
function assertPosPayments(payments: PosPayment[]): void {
  if (!Array.isArray(payments) || payments.length === 0) {
    throw new BusinessError('Indica al menos un medio de cobro.', 400, 'NO_PAYMENTS');
  }
  for (const p of payments) {
    if (!POS_PAYMENT_METHODS.includes(p.method)) throw InvalidPaymentMethodError(p.method);
    if (!Number.isFinite(p.amount) || p.amount < 0) {
      throw new BusinessError('Los montos cobrados deben ser numeros >= 0.', 400, 'INVALID_PAYMENT_AMOUNT');
    }
  }
}

const InvalidCardSurchargeError = () =>
  new BusinessError(
    'El recargo de tarjeta debe ser un porcentaje entre 0 y 100.',
    400,
    'INVALID_CARD_SURCHARGE',
  );

function parseCardSurchargePercent(raw: unknown): number {
  if (raw === undefined || raw === null || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw InvalidCardSurchargeError();
  return Math.round(n * 100) / 100;
}

function roundMoney(n: number): number {
  return Math.round(n * 100) / 100;
}

export const posService = {
  async createSale(
    userId: string,
    input: {
      items: PosSaleItem[];
      payments: PosPayment[];
      emitInvoice?: boolean;
      cardSurchargePercent?: number;
    },
  ) {
    assertPosPayments(input.payments);

    const order = await db.transaction(async (tx: Tx) => {
      const session = await tx.query.cashSessions.findFirst({
        where: and(eq(schema.cashSessions.userId, userId), eq(schema.cashSessions.status, 'OPEN'), eq(schema.cashSessions.channel, 'LOCAL')),
      });
      if (!session) throw NoCashSessionOpenError();

      const consumidorFinal = await tx.query.clients.findFirst({
        where: and(eq(schema.clients.cuit, '00000000000'), eq(schema.clients.isActive, true)),
      });
      if (!consumidorFinal) throw ConsumidorFinalNotFoundError();

      const defaultTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.isDefault, true),
      });
      if (!defaultTier) throw PriceNotFoundError('N/A');

      const resolvedItems: Array<{
        productId: string;
        quantity: number;
        listPrice: number;
        unitPrice: number;
        unitCost: number;
        subtotal: number;
        description?: string;
        isStockManaged: boolean;
      }> = [];

      for (const item of input.items) {
        let resolvedProductId = item.productId;

        // Monto suelto: buscar producto "Monto Ajuste"
        if (!resolvedProductId) {
          const montoAjuste = await tx.query.products.findFirst({
            where: eq(schema.products.sku, 'MONTO-AJUSTE'),
          });
          if (!montoAjuste) throw PriceNotFoundError('MONTO-AJUSTE');

          const price = item.unitPrice ?? 0;
          resolvedItems.push({
            productId: montoAjuste.id,
            quantity: item.quantity,
            listPrice: price,
            unitPrice: price,
            unitCost: 0,
            subtotal: price * item.quantity,
            description: item.description,
            isStockManaged: false,
          });
          continue;
        }

        const product = await tx.query.products.findFirst({
          where: eq(schema.products.id, resolvedProductId),
          columns: { isStockManaged: true },
        });

        const tierPrice = await tx.query.productPrices.findFirst({
          where: and(
            eq(schema.productPrices.productId, resolvedProductId),
            eq(schema.productPrices.priceTierId, defaultTier.id),
          ),
        });
        if (!tierPrice) throw PriceNotFoundError(resolvedProductId);

        const finalPrice = item.unitPrice !== undefined ? item.unitPrice : Number(tierPrice.price);
        const unitCost = await inventoryService.getAvgCost(tx, resolvedProductId);

        resolvedItems.push({
          productId: resolvedProductId,
          quantity: item.quantity,
          listPrice: Number(tierPrice.price),
          unitPrice: finalPrice,
          unitCost,
          subtotal: finalPrice * item.quantity,
          description: item.description,
          isStockManaged: product?.isStockManaged ?? true,
        });
      }

      const total = resolvedItems.reduce((sum, i) => sum + i.subtotal, 0);

      const [order] = await tx
        .insert(schema.orders)
        .values({
          clientId: consumidorFinal.id,
          priceTierId: defaultTier.id,
          channel: 'LOCAL',
          cashSessionId: session.id,
          subtotal: String(total),
          total: String(total),
          status: 'CONFIRMED',
        })
        .returning();

      await tx.insert(schema.orderItems).values(
        resolvedItems.map((item) => ({
          orderId: order.id,
          productId: item.productId,
          quantity: item.quantity,
          listPrice: String(item.listPrice),
          unitPrice: String(item.unitPrice),
          unitCost: String(item.unitCost),
          subtotal: String(item.subtotal),
          description: item.description,
        })),
      );

      // Descontar stock (solo productos con gestión de stock)
      // TEMPORAL: Bypasear límite de stock para venta minorista (sin tiempo de cargar stock inicial)
      /*
      const stockItems = resolvedItems
        .filter((i) => i.isStockManaged)
        .map((i) => ({ productId: i.productId, quantity: i.quantity }));
      if (stockItems.length > 0) {
        await inventoryService.decrementStock(tx, stockItems, `pos-sale:${order.id}`, userId);
      }
      */

      // Procesar pagos (montos base, deben cubrir el total del pedido)
      const paymentTotal = input.payments.reduce((sum, p) => sum + p.amount, 0);
      if (Math.abs(paymentTotal - total) > 0.001) throw PaymentMismatchError(total, paymentTotal);

      // Recargo por tarjeta: fijo global de Settings (no modificable desde caja).
      const settings = await tx.query.settings.findFirst();
      const surchargePercent = settings ? parseCardSurchargePercent(settings.cardSurchargePercent) : 0;

      for (const payment of input.payments) {
        const surcharge =
          payment.method === 'CARD' ? roundMoney((payment.amount * surchargePercent) / 100) : 0;
        await tx.insert(schema.payments).values({
          orderId: order.id,
          method: payment.method,
          amount: String(roundMoney(payment.amount + surcharge)),
          surcharge: String(surcharge),
        });
      }

      return tx.query.orders.findFirst({
        where: eq(schema.orders.id, order.id),
        with: {
          items: { with: { product: { columns: { name: true, sku: true, barcode: true } } } },
          payments: true,
        },
      });
    });

    // La regla vive aca, no en el navegador: si entro un cobro que no es efectivo
    // el comprobante sale si o si, aunque el cliente no lo haya pedido (o lo haya
    // pedido en false). Con efectivo puro manda lo que eligio el operador.
    if (order && shouldEmitInvoice(input.payments, input.emitInvoice)) {
      // Fuera de la transaccion a proposito: la venta ya esta cobrada y el stock
      // descontado. Si ARCA falla, emitFacturaC deja una Invoice en ERROR y la
      // venta sobrevive — el ticket muestra el estado y el resumen la lista como
      // pendiente, en vez de perder la operacion en el mostrador.
      const invoice = await arcaService.emitFacturaC(order.id);
      return { ...order, invoice };
    }

    return order;
  },

  /**
   * Ventas de la caja local en un dia calendario argentino. Base del resumen
   * diario: `invoices` viene incluido para poder separar las declaradas de las
   * que no, sin una segunda consulta. `argentineDayRangeUtc` valida la fecha.
   */
  async findSalesByDay(date: string) {
    const { from, to } = argentineDayRangeUtc(date);

    return db.query.orders.findMany({
      where: and(
        eq(schema.orders.channel, 'LOCAL'),
        ne(schema.orders.status, 'CANCELLED'),
        gte(schema.orders.createdAt, from),
        lt(schema.orders.createdAt, to),
      ),
      orderBy: asc(schema.orders.orderNumber),
      with: {
        items: { with: { product: { columns: { name: true, sku: true } } } },
        payments: true,
        invoices: true,
      },
    });
  },

  async searchProducts(query: string) {
    const barcodeVariants = barcodeQueryVariants(query);

    const conditions = [eq(schema.products.isActive, true)];
    conditions.push(
      barcodeVariants
        ? or(
            inArray(schema.products.barcode, barcodeVariants),
            inArray(schema.products.sku, barcodeVariants),
          )!
        : (sql`(${schema.products.name} ILIKE ${'%' + query + '%'} OR ${schema.products.sku} ILIKE ${'%' + query + '%'})` as any),
    );

    // Orden por relevancia ANTES del limit: con `limit` sin `orderBy`, un SKU corto
    // y exacto (papas sueltas) se perdía entre 20 coincidencias parciales.
    const needle = query.trim().toLowerCase();
    const relevance = sql`case
      when lower(${schema.products.sku}) = ${needle} then 0
      when lower(coalesce(${schema.products.barcode}, '')) = ${needle} then 0
      when lower(${schema.products.sku}) like ${needle + '%'} then 1
      when lower(${schema.products.name}) like ${needle + '%'} then 2
      else 3
    end`;

    const products = await db.query.products.findMany({
      where: and(...conditions),
      limit: 20,
      orderBy: [relevance, sql`length(${schema.products.sku})`, asc(schema.products.name)],
      with: { inventory: { columns: { quantity: true } } },
    });

    const defaultTier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.isDefault, true),
    });

    return Promise.all(
      products.map(async (p) => {
        const stock = p.inventory?.quantity ?? 0;
        let price: string | null = null;
        if (defaultTier) {
          const tierPrice = await db.query.productPrices.findFirst({
            where: and(
              eq(schema.productPrices.productId, p.id),
              eq(schema.productPrices.priceTierId, defaultTier.id),
            ),
          });
          price = tierPrice?.price ?? null;
        }
        return {
          id: p.id,
          name: p.name,
          sku: p.sku,
          barcode: p.barcode,
          unitLabel: p.unitLabel,
          imageUrl: p.imageUrl,
          stock,
          minStock: p.minStock,
          isLowStock: p.minStock > 0 && stock < p.minStock,
          price,
        };
      }),
    );
  },

  async findSalesBySession(sessionId: string, filters: { page?: number; limit?: number } = {}) {
    const { page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const where = eq(schema.orders.cashSessionId, sessionId);
    const data = await db.query.orders.findMany({
      where,
      orderBy: desc(schema.orders.createdAt),
      limit,
      offset,
      with: { items: { with: { product: true } }, payments: true },
    });
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(schema.orders).where(where);

    return { data, total, page, limit };
  },
};
