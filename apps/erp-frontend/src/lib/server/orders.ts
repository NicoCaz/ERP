import { and, desc, eq, ilike, inArray, isNotNull, isNull, ne, or, sql } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError, productSearchWhere } from './catalog';
import { inventoryService } from './inventory';
import { ledgerService } from './ledger';
import { arcaService } from './arca';
import { shouldEmitInvoice } from '$lib/pos-invoicing';

type OrderStatus = (typeof schema.orderStatusEnum.enumValues)[number];

export const PaymentMismatchError = (expected: number, received: number) =>
  new BusinessError(
    `La suma de los pagos ($${received}) no coincide con el total del pedido ($${expected})`,
    400,
    'PAYMENT_MISMATCH',
  );
export const OrderNotFoundError = () => new BusinessError('Pedido no encontrado', 404, 'ORDER_NOT_FOUND');
export const PriceNotFoundError = (productId: string) =>
  new BusinessError(
    `No se encontró precio para el producto ${productId} en la lista de precios seleccionada`,
    404,
    'PRICE_NOT_FOUND',
  );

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
      if (!client) throw new BusinessError('El pedido requiere un cliente válido y activo', 400, 'ORDER_REQUIRES_CLIENT');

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

    // Misma regla que la caja local (pos-invoicing): tarjeta/QR facturan siempre,
    // efectivo solo si el operador lo pidió, transferencia/cuenta corriente nunca.
    if (order && shouldEmitInvoice(input.payments, input.emitInvoice)) {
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
      if (order.status !== 'PENDING' && order.status !== 'CONFIRMED') throw new BusinessError(
        'El pedido no puede ser cancelado (ya fue entregado o está cancelado)',
        409,
        'ORDER_NOT_CANCELLABLE',
      );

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
    const [updated] = await db
      .update(schema.orders)
      .set({ status, updatedAt: new Date() })
      .where(eq(schema.orders.id, id))
      .returning();
    if (!updated) throw OrderNotFoundError();
    return updated;
  },

  async findAll(
    filters: {
      page?: number;
      limit?: number;
      search?: string;
      status?: OrderStatus;
      source?: 'ALL' | 'LOCAL' | 'CAJA_1' | 'CAJA_2' | 'CAJA_3' | 'DISTRIBUIDORA' | 'BO';
      tier?: 'ALL' | 'MINORISTA' | 'MAYORISTA';
    } = {},
  ) {
    const { page = 1, limit = 50, search, status, source, tier } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (status) conditions.push(eq(schema.orders.status, status));

    // Filtro por Caja / Origen: CAJA_1, CAJA_2, CAJA_3, LOCAL, DISTRIBUIDORA, BO
    if (source === 'CAJA_1' || source === 'CAJA_2' || source === 'CAJA_3') {
      const cajaNum = parseInt(source.replace('CAJA_', ''), 10);
      conditions.push(
        inArray(
          schema.orders.cashSessionId,
          db
            .select({ id: schema.cashSessions.id })
            .from(schema.cashSessions)
            .where(
              and(
                eq(schema.cashSessions.channel, 'LOCAL'),
                eq(schema.cashSessions.cajaNumber, cajaNum),
              ),
            ),
        ),
      );
    } else if (source === 'LOCAL') {
      conditions.push(eq(schema.orders.channel, 'LOCAL'));
    } else if (source === 'DISTRIBUIDORA') {
      conditions.push(and(eq(schema.orders.channel, 'DISTRIBUIDORA'), isNotNull(schema.orders.cashSessionId))!);
    } else if (source === 'BO') {
      conditions.push(isNull(schema.orders.cashSessionId));
    }

    // Filtro por Lista de precios: Minorista (default) o Mayorista
    if (tier === 'MAYORISTA' || tier === 'MINORISTA') {
      const mayoristaTier = await db.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.name, 'Mayorista'),
      });
      if (mayoristaTier) {
        if (tier === 'MAYORISTA') {
          conditions.push(eq(schema.orders.priceTierId, mayoristaTier.id));
        } else {
          conditions.push(ne(schema.orders.priceTierId, mayoristaTier.id));
        }
      }
    }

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
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.orders.findMany({
      where,
      orderBy: desc(schema.orders.createdAt),
      limit,
      offset,
      with: { client: true, payments: true, priceTier: true, cashSession: { columns: { cajaNumber: true, channel: true } } },
    });
    const total = await db.$count(schema.orders, where);

    return { data, total, page, limit };
  },

  async findById(id: string) {
    const order = await db.query.orders.findFirst({
      where: eq(schema.orders.id, id),
      with: {
        items: { with: { product: true } },
        payments: true,
        client: true,
        invoices: { orderBy: (i, { desc }) => desc(i.createdAt) },
      },
    });
    if (!order) throw OrderNotFoundError();
    return order;
  },

  /** Búsqueda de productos con precio Mayorista, sin costo — para la caja B2B. */
  async searchProductsForB2B(query: string) {
    const mayoristaTier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.name, 'Mayorista'),
    });

    const products = await db.query.products.findMany({
      where: and(eq(schema.products.isActive, true), query ? productSearchWhere(query) : undefined),
      limit: 100,
      orderBy: (p, { asc }) => asc(p.name),
      with: {
        inventory: { columns: { quantity: true } },
        prices: {
          where: mayoristaTier ? eq(schema.productPrices.priceTierId, mayoristaTier.id) : sql`false`,
          limit: 1,
        },
      },
    });

    return products.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unitLabel: p.unitLabel,
      imageUrl: p.imageUrl,
      stock: p.inventory?.quantity ?? 0,
      // numeric anidado viaja por json_agg y pierde los ceros ("2500.00" → "2500"): se re-formatea.
      price: p.prices[0] ? Number(p.prices[0].price).toFixed(2) : null,
    }));
  },
};
