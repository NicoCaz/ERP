import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db, schema, type DB } from './db';
import { BusinessError } from './catalog';
import { inventoryService } from './inventory';
import { ledgerService } from './ledger';
import { arcaService } from './arca';
import { barcodeQueryVariants } from '$lib/barcode-query';

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
type OrderStatus = (typeof schema.orderStatusEnum.enumValues)[number];

export const OrderRequiresClientError = () =>
  new BusinessError('El pedido requiere un cliente válido y activo', 400, 'ORDER_REQUIRES_CLIENT');
export const PaymentMismatchError = (expected: number, received: number) =>
  new BusinessError(
    `La suma de los pagos ($${received}) no coincide con el total del pedido ($${expected})`,
    400,
    'PAYMENT_MISMATCH',
  );
export const OrderNotCancellableError = () =>
  new BusinessError(
    'El pedido no puede ser cancelado (ya fue entregado o está cancelado)',
    409,
    'ORDER_NOT_CANCELLABLE',
  );
export const OrderNotFoundError = () => new BusinessError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
export const PriceNotFoundError = (productId: string) =>
  new BusinessError(
    `No se encontró precio para el producto ${productId} en la lista de precios seleccionada`,
    404,
    'PRICE_NOT_FOUND',
  );

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

interface CreateOrderItem {
  productId: string;
  quantity: number;
  unitPrice?: number;
}

interface CreateOrderPayment {
  method: (typeof schema.paymentMethodEnum.enumValues)[number];
  amount: number;
}

interface CreateOrderInput {
  clientId: string;
  items: CreateOrderItem[];
  payments: CreateOrderPayment[];
  priceTierId?: string;
  notes?: string;
  status?: OrderStatus;
  channel?: (typeof schema.salesChannelEnum.enumValues)[number];
  cashSessionId?: string;
  emitInvoice?: boolean;
}

export const orderService = {
  async createOrder(input: CreateOrderInput, userId?: string) {
    const order = await db.transaction(async (tx: Tx) => {
      const client = await tx.query.clients.findFirst({
        where: and(eq(schema.clients.id, input.clientId), eq(schema.clients.isActive, true)),
      });
      if (!client) throw OrderRequiresClientError();

      // B2B siempre usa tier "Mayorista"
      const mayoristaTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.name, 'Mayorista'),
      });
      const defaultTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.isDefault, true),
      });
      const priceTierId = input.priceTierId ?? mayoristaTier?.id ?? client.priceTierId;

      const resolvedItems: Array<{
        productId: string;
        quantity: number;
        listPrice: number;
        unitPrice: number;
        unitCost: number;
        subtotal: number;
      }> = [];

      for (const item of input.items) {
        let listPrice: number | undefined;

        if (mayoristaTier) {
          const tierPrice = await tx.query.productPrices.findFirst({
            where: and(
              eq(schema.productPrices.productId, item.productId),
              eq(schema.productPrices.priceTierId, mayoristaTier.id),
            ),
          });
          if (tierPrice) listPrice = Number(tierPrice.price);
        }
        if (listPrice === undefined && defaultTier) {
          const defaultPrice = await tx.query.productPrices.findFirst({
            where: and(
              eq(schema.productPrices.productId, item.productId),
              eq(schema.productPrices.priceTierId, defaultTier.id),
            ),
          });
          if (defaultPrice) listPrice = Number(defaultPrice.price);
        }
        if (listPrice === undefined) throw PriceNotFoundError(item.productId);

        const unitPrice = item.unitPrice !== undefined ? item.unitPrice : listPrice;
        const unitCost = await inventoryService.getAvgCost(tx, item.productId);

        resolvedItems.push({
          productId: item.productId,
          quantity: item.quantity,
          listPrice,
          unitPrice,
          unitCost,
          subtotal: unitPrice * item.quantity,
        });
      }

      const total = resolvedItems.reduce((sum, i) => sum + i.subtotal, 0);

      const [order] = await tx
        .insert(schema.orders)
        .values({
          clientId: input.clientId,
          priceTierId,
          subtotal: String(total),
          total: String(total),
          status: input.status || 'PENDING',
          channel: input.channel,
          cashSessionId: input.cashSessionId,
          notes: input.notes,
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
        })),
      );

      // Descontar stock
      // TEMPORAL: Bypasear límite de stock para venta mayorista (sin tiempo de cargar stock inicial)
      /*
      await inventoryService.decrementStock(
        tx,
        resolvedItems.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        `order:${order.id}`,
        userId,
      );
      */

      // Procesar pagos
      const paymentTotal = input.payments.reduce((sum, p) => sum + p.amount, 0);
      if (Math.abs(paymentTotal - total) > 0.001) throw PaymentMismatchError(total, paymentTotal);

      for (const payment of input.payments) {
        await tx.insert(schema.payments).values({
          orderId: order.id,
          method: payment.method,
          amount: String(payment.amount),
        });

        if (payment.method === 'ACCOUNT') {
          await ledgerService.charge(tx, input.clientId, payment.amount, order.id);
        }
      }

      return tx.query.orders.findFirst({
        where: eq(schema.orders.id, order.id),
        with: { items: { with: { product: true } }, payments: true },
      });
    });

    if (input.emitInvoice && order) {
      await arcaService.emitFacturaC(order.id);
    }

    return order;
  },

  async cancelOrder(id: string, reason: string | undefined, userId?: string) {
    return db.transaction(async (tx: Tx) => {
      const order = await tx.query.orders.findFirst({
        where: eq(schema.orders.id, id),
        with: { items: true, payments: true },
      });
      if (!order) throw OrderNotFoundError();
      if (order.status !== 'PENDING' && order.status !== 'CONFIRMED') throw OrderNotCancellableError();

      // Devolver stock
      await inventoryService.incrementStock(
        tx,
        order.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        'RETURN',
        `cancel-order:${order.id}`,
        userId,
      );

      // Revertir deuda
      for (const payment of order.payments) {
        if (payment.method === 'ACCOUNT') {
          await ledgerService.creditNote(
            tx,
            order.clientId,
            Number(payment.amount),
            order.id,
            reason || 'Cancelación de pedido a cuenta',
          );
        }
      }

      const [updated] = await tx
        .update(schema.orders)
        .set({ status: 'CANCELLED', deliveryRouteId: null, updatedAt: new Date() })
        .where(eq(schema.orders.id, id))
        .returning();
      return updated;
    });
  },

  async updateStatus(id: string, status: OrderStatus) {
    const order = await db.query.orders.findFirst({ where: eq(schema.orders.id, id) });
    if (!order) throw OrderNotFoundError();
    const [updated] = await db
      .update(schema.orders)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.orders.id, id))
      .returning();
    return updated;
  },

  async findAll(filters: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    clientId?: string;
    from?: string;
    to?: string;
  } = {}) {
    const { page = 1, limit = 50, search, status, clientId, from, to } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (status) conditions.push(eq(schema.orders.status, status as OrderStatus));
    if (clientId) conditions.push(eq(schema.orders.clientId, clientId));
    if (search) {
      // Se busca por nombre de cliente (tabla de al lado, via subselect) o por id de pedido.
      conditions.push(
        or(
          inArray(
            schema.orders.clientId,
            db
              .select({ id: schema.clients.id })
              .from(schema.clients)
              .where(
                or(
                  ilike(schema.clients.name, `%${search}%`),
                  ilike(schema.clients.businessName, `%${search}%`),
                ),
              ),
          ),
          sql`${schema.orders.id}::text ILIKE ${'%' + search + '%'}`,
        )!,
      );
    }
    if (from) conditions.push(gte(schema.orders.createdAt, new Date(from)));
    if (to) conditions.push(lte(schema.orders.createdAt, endOfDay(to)));
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.orders.findMany({
      where,
      orderBy: desc(schema.orders.createdAt),
      limit,
      offset,
      with: { client: true, payments: true },
    });
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(schema.orders).where(where);

    return { data, total, page, limit };
  },

  async findById(id: string) {
    const order = await db.query.orders.findFirst({
      where: eq(schema.orders.id, id),
      with: {
        items: { with: { product: true } },
        payments: true,
        client: true,
      },
    });
    if (!order) throw OrderNotFoundError();
    return order;
  },

  /** Búsqueda de productos con precio Mayorista, sin costo — para la caja B2B. */
  async searchProductsForB2B(query: string) {
    const barcodeVariants = barcodeQueryVariants(query ?? '');

    const conditions = [eq(schema.products.isActive, true)];
    if (query) {
      conditions.push(
        barcodeVariants
          ? or(
              inArray(schema.products.barcode, barcodeVariants),
              inArray(schema.products.sku, barcodeVariants),
            )!
          : (sql`(${schema.products.name} ILIKE ${'%' + query + '%'} OR ${schema.products.sku} ILIKE ${'%' + query + '%'})` as any),
      );
    }

    const products = await db.query.products.findMany({
      where: and(...conditions),
      limit: 30,
      orderBy: (p, { asc }) => asc(p.name),
      with: {
        inventory: { columns: { quantity: true } },
      },
    });

    const mayoristaTier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.name, 'Mayorista'),
    });

    const results = await Promise.all(
      products.map(async (p) => {
        let price: string | null = null;
        if (mayoristaTier) {
          const tierPrice = await db.query.productPrices.findFirst({
            where: and(
              eq(schema.productPrices.productId, p.id),
              eq(schema.productPrices.priceTierId, mayoristaTier.id),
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
          stock: p.inventory?.quantity ?? 0,
          price,
        };
      }),
    );

    return results;
  },
};
