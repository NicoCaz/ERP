import { and, desc, eq, inArray, or, sql } from 'drizzle-orm';
import { db, schema, type DB } from './db';
import { BusinessError } from './catalog';
import { inventoryService } from './inventory';
import { arcaService } from './arca';
import { PaymentMismatchError, PriceNotFoundError } from './orders';
import { barcodeQueryVariants } from '$lib/barcode-query';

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
interface PosPayment {
  method: 'CASH' | 'CARD';
  amount: number;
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
      const stockItems = resolvedItems
        .filter((i) => i.isStockManaged)
        .map((i) => ({ productId: i.productId, quantity: i.quantity }));
      if (stockItems.length > 0) {
        await inventoryService.decrementStock(tx, stockItems, `pos-sale:${order.id}`, userId);
      }

      // Procesar pagos (montos base, deben cubrir el total del pedido)
      const paymentTotal = input.payments.reduce((sum, p) => sum + p.amount, 0);
      if (Math.abs(paymentTotal - total) > 0.001) throw PaymentMismatchError(total, paymentTotal);

      // Recargo por tarjeta: % de esta cobrada (no Settings global). Siempre recargo (>= 0).
      const surchargePercent = parseCardSurchargePercent(input.cardSurchargePercent);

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

    if (input.emitInvoice && order) {
      const invoice = await arcaService.emitFacturaC(order.id);
      return { ...order, invoice };
    }

    return order;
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

    const products = await db.query.products.findMany({
      where: and(...conditions),
      limit: 20,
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
