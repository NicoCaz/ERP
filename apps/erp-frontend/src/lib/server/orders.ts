import { and, asc, eq, gte, ilike, inArray, isNotNull, isNull, lt, ne, or, sql, type Column, type SQL } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError, productSearchWhere } from './catalog';
import { inventoryService } from './inventory';
import { ledgerService } from './ledger';
import { arcaService, reservePendingInvoice } from './arca';
import { argentineDayRangeUtc, shouldEmitInvoice } from '$lib/pos-invoicing';
import { round2 } from '$lib/utils';
import { hasExactCents, sameSale, toCents, type SaleShape } from '$lib/checkout-guards';
import { cancelBlockReason, canTransition, chargesOnCreate } from '$lib/order-status';
import { lockOpenSession, NoCashSessionOpenError } from './cash-session';
import { CONSUMIDOR_FINAL_CUIT, isEligibleDebtClient } from '$lib/pos-debt';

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
  wholesale?: boolean;
}

interface CreateOrderPayment {
  method: (typeof schema.paymentMethodEnum.enumValues)[number];
  amount: number;
}

interface CreateOrderInput {
  clientId: string;
  quoteName?: string;
  items: CreateOrderItem[];
  payments: CreateOrderPayment[];
  priceTierId?: string;
  notes?: string;
  status?: OrderStatus;
  channel?: (typeof schema.salesChannelEnum.enumValues)[number];
  cashSessionId?: string;
  emitInvoice?: boolean;
  /** Quote being confirmed or re-saved: deleted in the same transaction. */
  fromQuoteId?: string;
  /** Delivery surcharge already inside the unit prices; kept only while it is a quote. */
  surchargePct?: number;
  /** Idempotency key from the browser: a retry returns the order already created. */
  clientRequestId?: string;
}

/** True when an insert lost the race on Order_clientRequestId_key (double click / retry). */
export function isClientRequestIdConflict(err: unknown): boolean {
  const e = err as { code?: string; constraint_name?: string; cause?: { code?: string; constraint_name?: string } } | null;
  const pg = e?.code ? e : e?.cause;
  return pg?.code === '23505' && pg.constraint_name === 'Order_clientRequestId_key';
}

export const IdempotencyConflictError = () =>
  new BusinessError(
    'Esta clave de operación ya fue usada para otra venta distinta. Revisá los tickets antes de reintentar.',
    409,
    'IDEMPOTENCY_CONFLICT',
  );

const InvalidUnitPriceError = () =>
  new BusinessError('El precio unitario debe ser mayor a 0 y en centavos exactos.', 400, 'INVALID_UNIT_PRICE');

/** Every payment is a finite amount in whole cents; returns their total in cents. */
export function paymentsTotalCents(payments: Array<{ amount: number }>): number {
  for (const p of payments) {
    if (!hasExactCents(p.amount)) {
      throw new BusinessError('Los montos de pago deben estar en centavos exactos.', 400, 'INVALID_PAYMENT_AMOUNT');
    }
  }
  return payments.reduce((sum, p) => sum + toCents(p.amount), 0);
}

/** Order as stored, with what a replay compares (items with product sku, payments, invoices). */
type PersistedSale = {
  channel: string;
  clientId: string;
  status: string;
  cashSession?: { cajaNumber: number } | null;
  invoices: Array<{ status: string }>;
  items: Array<{
    productId: string;
    quantity: number;
    listPrice: string;
    unitPrice: string;
    description: string | null;
    unitSurcharge?: string | null;
    surchargeReason?: string | null;
    product?: { sku: string | null } | null;
  }>;
  payments: Array<{ method: string; amount: string; surcharge: string }>;
};

/**
 * Stored order as a SaleShape. `price` picks the per-line price the request knows: the POS
 * sends list prices (offers re-price server-side), B2B sends the charged unit price.
 * Free-amount lines (MONTO-AJUSTE) become "temp" with their description.
 */
export function persistedSaleShape(
  order: PersistedSale,
  opts: { price: 'listPrice' | 'unitPrice'; caja?: boolean; client?: boolean },
): SaleShape {
  return {
    channel: order.channel,
    cajaNumber: opts.caja ? (order.cashSession?.cajaNumber ?? null) : null,
    clientId: opts.client ? order.clientId : null,
    status: opts.client ? order.status : null,
    owesInvoice: order.invoices.length > 0,
    items: order.items.map((i) => {
      const temp = i.product?.sku === 'MONTO-AJUSTE';
      return {
        productId: temp ? 'temp' : i.productId,
        quantity: i.quantity,
        unitPriceCents: toCents(Number(i[opts.price])),
        tempDescription: temp ? i.description : null,
        surchargeCents: toCents(Number(i.unitSurcharge ?? 0)),
        surchargeReason: i.surchargeReason ?? null,
      };
    }),
    payments: order.payments.map((p) => ({
      method: p.method,
      amountCents: toCents(Number(p.amount)),
      surchargeCents: toCents(Number(p.surcharge)),
    })),
  };
}

/** A clientRequestId replay must be the very same sale; checked before any ARCA call. */
export function assertSameSale(existing: SaleShape, expected: SaleShape): void {
  if (!sameSale(existing, expected)) throw IdempotencyConflictError();
}

const findOrderByRequestId = (clientRequestId: string) =>
  db.query.orders.findFirst({
    where: eq(schema.orders.clientRequestId, clientRequestId),
    with: {
      items: { with: { product: true } },
      payments: true,
      invoices: { orderBy: (i, { desc }) => desc(i.createdAt) },
    },
  });

export const QuoteNotFoundError = () =>
  new BusinessError('El presupuesto ya no existe o ya fue confirmado', 404, 'QUOTE_NOT_FOUND');

// Locks the quote row and removes it with its items. A quote has no payments,
// account entries or invoices (chargesOnCreate), so nothing else references it.
async function deleteQuoteTx(tx: Tx, id: string) {
  const [quote] = await tx
    .select({ id: schema.orders.id })
    .from(schema.orders)
    .where(and(eq(schema.orders.id, id), eq(schema.orders.status, 'QUOTE')))
    .for('update');
  if (!quote) throw QuoteNotFoundError();
  await tx.delete(schema.orderItems).where(eq(schema.orderItems.orderId, id));
  await tx.delete(schema.orders).where(eq(schema.orders.id, id));
}

const INT4_MAX = 2_147_483_647;

/** Only what a ticket shows: never the raw ARCA request/response. */
export function ticketInvoice(inv: {
  id: string; status: string; puntoDeVenta: number; numero: number | null; cae: string | null;
  caeVto: Date | string | null; isMock: boolean; arcaErrorMsg: string | null;
}) {
  const { id, status, puntoDeVenta, numero, cae, caeVto, isMock, arcaErrorMsg } = inv;
  return { id, status, puntoDeVenta, numero, cae, caeVto, isMock, arcaErrorMsg };
}

export const orderService = {
  async createOrder(input: CreateOrderInput, userId?: string) {
    const status = input.status || 'PENDING';
    const charges = chargesOnCreate(status);
    // Misma regla que la caja local (pos-invoicing): tarjeta/QR facturan siempre,
    // efectivo solo si el operador lo pidió, transferencia/cuenta corriente nunca.
    const emitsInvoice = charges && shouldEmitInvoice(input.payments, input.emitInvoice);
    const requestedCents = charges ? paymentsTotalCents(input.payments) : undefined;
    // A replay returns the first order, once it is proven to be the same sale, and waits for
    // its invoice (the PENDING reservation) instead of emitting a second one.
    const replay = async (existing: NonNullable<Awaited<ReturnType<typeof findOrderByRequestId>>>) => {
      if (existing.quoteName !== (input.quoteName ?? null)) throw IdempotencyConflictError();
      assertSameSale(persistedSaleShape(existing, { price: 'unitPrice', client: true }), {
        channel: input.channel ?? 'DISTRIBUIDORA',
        clientId: input.clientId,
        status,
        owesInvoice: emitsInvoice,
        // A missing unit price cannot be proven equal: the replay is rejected (safe side).
        items: input.items.map((i) => ({
          productId: i.productId,
          quantity: i.quantity,
          unitPriceCents: i.unitPrice !== undefined ? toCents(i.unitPrice) : null,
        })),
        payments: (charges ? input.payments : []).map((p) => ({
          method: p.method,
          amountCents: toCents(p.amount),
          surchargeCents: 0,
        })),
      });
      // Same shape as posService.replaySale: the register shows the real invoice, not a guess.
      const { invoices, ...order } = existing;
      const invoice = existing.status !== 'CANCELLED' && invoices.some((i) => i.status === 'PENDING')
        ? await arcaService.ensureFacturaC(existing.id)
        : (invoices.find((i) => i.status === 'ISSUED') ?? invoices[0]);
      return { ...order, ...(invoice ? { invoice: ticketInvoice(invoice) } : {}) };
    };
    // Replay before touching the quote: the first attempt already deleted it.
    if (input.clientRequestId) {
      const existing = await findOrderByRequestId(input.clientRequestId);
      if (existing) return replay(existing);
    }
    let replayed = false;
    const order = await db.transaction(async (tx: Tx) => {
      if (input.fromQuoteId) await deleteQuoteTx(tx, input.fromQuoteId);
      // Hold the cash session (FOR SHARE) so a concurrent close cannot slip between
      // the route's check and this insert.
      if (input.cashSessionId) {
        const session = await lockOpenSession(tx, 'DISTRIBUIDORA');
        if (!session || session.id !== input.cashSessionId) throw NoCashSessionOpenError();
      }
      const client = await tx.query.clients.findFirst({
        where: and(eq(schema.clients.id, input.clientId), eq(schema.clients.isActive, true)),
      });
      if (!client) throw new BusinessError('El pedido requiere un cliente válido y activo', 400, 'ORDER_REQUIRES_CLIENT');
      if (input.quoteName && client.cuit !== CONSUMIDOR_FINAL_CUIT) {
        throw new BusinessError('El nombre ocasional requiere Consumidor Final.', 400, 'INVALID_QUOTE_CLIENT');
      }
      if (!isEligibleDebtClient(client) && input.payments.some((p) => p.method === 'ACCOUNT')) {
        throw new BusinessError('Para usar cuenta corriente seleccioná un cliente registrado.', 400, 'ACCOUNT_REQUIRES_CLIENT');
      }

      // B2B siempre usa tier "Mayorista"
      const mayoristaTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.name, 'Mayorista'),
      });
      const defaultTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.isDefault, true),
      });
      const priceTierId = input.priceTierId ?? mayoristaTier?.id ?? client.priceTierId;
      const isDistributorSale = input.channel === 'DISTRIBUIDORA';

      const resolvedItems: Array<{
        productId: string;
        quantity: number;
        listPrice: number;
        unitPrice: number;
        unitCost: number;
        subtotal: number;
        isStockManaged: boolean;
      }> = [];

      for (const item of input.items) {
        const product = await tx.query.products.findFirst({
          where: eq(schema.products.id, item.productId),
          columns: { isActive: true, isStockManaged: true },
        });
        if (!product) throw PriceNotFoundError(item.productId);
        if (!product.isActive) {
          throw new BusinessError(`El producto ${item.productId} está inactivo.`, 400, 'PRODUCT_INACTIVE');
        }
        if (!Number.isInteger(item.quantity) || item.quantity < 1) {
          throw new BusinessError('La cantidad debe ser un entero mayor a 0.', 400, 'INVALID_QUANTITY');
        }
        let listPrice: number | undefined;

        if (mayoristaTier && (!isDistributorSale || item.wholesale !== false)) {
          const tierPrice = await tx.query.productPrices.findFirst({
            where: and(
              eq(schema.productPrices.productId, item.productId),
              eq(schema.productPrices.priceTierId, mayoristaTier.id),
            ),
          });
          if (tierPrice && (!isDistributorSale || Number(tierPrice.price) > 0)) {
            listPrice = Number(tierPrice.price);
          }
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
        if (listPrice === undefined || (isDistributorSale && !(listPrice > 0))) {
          throw PriceNotFoundError(item.productId);
        }
        if (isDistributorSale && item.unitPrice === undefined) throw InvalidUnitPriceError();
        // The price actually charged, typed or from the list: positive and in whole cents.
        const resolved = item.unitPrice !== undefined ? item.unitPrice : listPrice;
        if (!Number.isFinite(resolved) || round2(resolved) <= 0 || !hasExactCents(resolved)) throw InvalidUnitPriceError();

        const unitPrice = round2(resolved);
        const unitCost = await inventoryService.getSaleCost(tx, item.productId);

        resolvedItems.push({
          productId: item.productId,
          quantity: item.quantity,
          listPrice,
          unitPrice,
          unitCost,
          subtotal: round2(unitPrice * item.quantity),
          isStockManaged: product.isStockManaged,
        });
      }

      const total = round2(resolvedItems.reduce((sum, i) => sum + i.subtotal, 0));
      if (charges && !(total > 0)) {
        throw new BusinessError('El total del pedido debe ser mayor a 0.', 400, 'INVALID_TOTAL');
      }

      const [order] = await tx
        .insert(schema.orders)
        .values({
          clientId: input.clientId,
          priceTierId,
          subtotal: String(total),
          total: String(total),
          status,
          channel: input.channel,
          cashSessionId: input.cashSessionId,
          notes: input.notes,
          quoteName: input.quoteName,
          clientRequestId: input.clientRequestId,
          ...(status === 'QUOTE' && {
            quotePaymentMethod: input.payments[0]?.method,
            quoteSurchargePct: String(input.surchargePct ?? 0),
          }),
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

      // A quote never touches stock. Only stock-managed products; decrementStock skips
      // anything without known stock.
      if (charges) {
        const stockItems = resolvedItems
          .filter((i) => i.isStockManaged)
          .map((i) => ({ productId: i.productId, quantity: i.quantity }));
        if (stockItems.length > 0) {
          await inventoryService.decrementStock(tx, stockItems, `order:${order.id}`, userId);
        }
      }

      // Procesar pagos (un presupuesto no registra pago, deuda ni factura)
      const payments = charges ? input.payments : [];
      if (charges && requestedCents !== toCents(total)) throw PaymentMismatchError(total, (requestedCents ?? 0) / 100);

      for (const payment of payments) {
        await tx.insert(schema.payments).values({
          orderId: order.id,
          method: payment.method,
          amount: String(payment.amount),
        });

        if (payment.method === 'ACCOUNT') {
          await ledgerService.charge(tx, input.clientId, payment.amount, order.id);
        }
      }

      if (emitsInvoice) await reservePendingInvoice(tx, order.id, total);

      return tx.query.orders.findFirst({
        where: eq(schema.orders.id, order.id),
        with: { items: { with: { product: true } }, payments: true },
      });
    }).catch(async (err) => {
      // A parallel retry waits for the quote and finds it already replaced by the first one.
      const quoteGone = err instanceof BusinessError && err.code === 'QUOTE_NOT_FOUND';
      if (input.clientRequestId && (quoteGone || isClientRequestIdConflict(err))) {
        const existing = await findOrderByRequestId(input.clientRequestId);
        if (existing) {
          replayed = true;
          return replay(existing);
        }
      }
      throw err;
    });
    if (replayed) return order;

    // Outside the transaction on purpose: the order survives an ARCA failure (ERROR invoice).
    const invoice = order && emitsInvoice ? await arcaService.ensureFacturaC(order.id) : undefined;

    return order && { ...order, ...(invoice ? { invoice: ticketInvoice(invoice) } : {}) };
  },

  async deleteQuote(id: string) {
    await db.transaction((tx: Tx) => deleteQuoteTx(tx, id));
  },

  async cancelOrder(id: string, reason: string | undefined, userId?: string) {
    return db.transaction(async (tx: Tx) => {
      // Row lock first: a concurrent cancel waits here and then sees CANCELLED.
      const [locked] = await tx
        .select({ id: schema.orders.id })
        .from(schema.orders)
        .where(eq(schema.orders.id, id))
        .for('update');
      if (!locked) throw OrderNotFoundError();
      const order = await tx.query.orders.findFirst({
        where: eq(schema.orders.id, id),
        with: { items: true, payments: true, invoices: true },
      });
      if (!order) throw OrderNotFoundError();
      // Share lock keeps the session from closing while this cancel is in flight.
      const [session] = order.cashSessionId
        ? await tx
            .select({ status: schema.cashSessions.status })
            .from(schema.cashSessions)
            .where(eq(schema.cashSessions.id, order.cashSessionId))
            .for('share')
        : [];
      const blocked = cancelBlockReason(order.status, {
        hasIssuedInvoice: order.invoices.some((i) => i.status === 'ISSUED'),
        sessionClosed: session?.status === 'CLOSED',
      });
      if (blocked) throw new BusinessError(blocked, 409, 'ORDER_NOT_CANCELLABLE');

      // Restore only what the sale really deducted (SALE movements), never the item quantities:
      // a product skipped for unknown stock must not come back as phantom stock.
      const saleMovements = await tx
        .select({ productId: schema.stockMovements.productId, quantity: schema.stockMovements.quantity })
        .from(schema.stockMovements)
        .where(
          and(
            eq(schema.stockMovements.type, 'SALE'),
            inArray(schema.stockMovements.reference, [`order:${order.id}`, `pos-sale:${order.id}`]),
          ),
        );
      const restored = new Map<string, number>();
      for (const m of saleMovements) restored.set(m.productId, (restored.get(m.productId) ?? 0) + Math.abs(m.quantity));
      const restoreItems = [...restored].map(([productId, quantity]) => ({ productId, quantity }));
      if (restoreItems.length > 0) {
        await inventoryService.incrementStock(tx, restoreItems, 'RETURN', `cancel-order:${order.id}`, userId);
      }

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
    if (!canTransition(order.status, status)) throw new BusinessError(
      status === 'CANCELLED'
        ? 'Para cancelar el pedido usá la opción Cancelar.'
        : 'Cambio de estado no permitido: un pedido no puede volver atrás ni salir de Cancelado.',
      409,
      'INVALID_ORDER_TRANSITION',
    );
    // Guard on the read status so a concurrent change cannot slip past the check.
    const [updated] = await db
      .update(schema.orders)
      .set({ status, updatedAt: new Date() })
      .where(and(eq(schema.orders.id, id), eq(schema.orders.status, order.status)))
      .returning();
    if (!updated) throw new BusinessError('El pedido cambió de estado. Recargá la página.', 409, 'ORDER_STATUS_CHANGED');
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
      /** Argentine calendar days (YYYY-MM-DD), inclusive; validated by the caller. */
      from?: string;
      to?: string;
      /** Only orders not yet assigned to a delivery route (logistics pickers). */
      /** Confirmed office orders without a delivery route. A register sale is already handed over. */
      toDeliver?: boolean;
      /** Column key (`?order=`); unknown/empty = date. Default direction: newest first. */
      order?: string;
      desc?: boolean;
    } = {},
  ) {
    const { page = 1, limit = 50, search, status, source, tier, from, to, toDeliver, order = '', desc: sortDesc = true } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (status) conditions.push(eq(schema.orders.status, status));
    if (from) conditions.push(gte(schema.orders.createdAt, argentineDayRangeUtc(from).from));
    if (to) conditions.push(lt(schema.orders.createdAt, argentineDayRangeUtc(to).to));
    if (toDeliver)
      conditions.push(
        eq(schema.orders.status, 'CONFIRMED'),
        eq(schema.orders.channel, 'DISTRIBUIDORA'),
        isNull(schema.orders.cashSessionId),
        isNull(schema.orders.deliveryRouteId),
      );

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
      // Quote label, client name, order number ("123" or "#123") or part of the order id.
      const digits = /^#?(\d+)$/.exec(search)?.[1];
      const n = digits ? Number(digits) : 0;
      const orderNumber = n >= 1 && n <= INT4_MAX ? n : undefined;
      conditions.push(
        or(
          ilike(schema.orders.quoteName, `%${search}%`),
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
          orderNumber !== undefined ? eq(schema.orders.orderNumber, orderNumber) : undefined,
        )!,
      );
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.orders.findMany({
      where,
      orderBy: (o) => {
        // Relational orderBy re-aliases every Column to the root table: inner tables use raw SQL.
        // `source` / `tier` mirror the labels the list shows (getOrderSource / getOrderTier).
        const sorts: Record<string, SQL | Column> = {
          number: o.orderNumber,
          source: sql`case when ${o.channel} = 'LOCAL' then 'Caja ' || coalesce((select s."cajaNumber" from "CashSession" s where s."id" = ${o.cashSessionId}), 1)
            when ${o.channel} = 'DISTRIBUIDORA' and ${o.cashSessionId} is not null then 'Caja Distribuidora' else 'Backoffice' end`,
          tier: sql`(select case when t."name" = 'Mayorista' or not t."isDefault" then 'Mayorista' else 'Minorista' end from "PriceTier" t where t."id" = ${o.priceTierId})`,
          client: sql`coalesce(${o.quoteName}, (select coalesce(nullif(c."businessName", ''), c."name") from "Client" c where c."id" = ${o.clientId}))`,
          total: o.total,
          status: o.status,
        };
        const dir = sql.raw(sortDesc ? 'desc' : 'asc');
        const key = Object.hasOwn(sorts, order) ? sorts[order] : o.createdAt;
        return [sql`${key} ${dir} nulls last`, sql`${o.id} ${dir}`];
      },
      limit,
      offset,
      with: { client: true, payments: true, priceTier: true, cashSession: { columns: { cajaNumber: true, channel: true } } },
    });
    const total = await db.$count(schema.orders, where);

    return { data, total, page, limit };
  },

  /** Saved quotes for the register, newest first. Only what staff need to read: no contact data or costs. */
  async findQuotes({ search, page }: { search?: string; page: number }) {
    const { data, total, limit } = await this.findAll({ status: 'QUOTE', search, page, limit: 20 });
    const items = data.length
      ? await db.query.orderItems.findMany({
          where: inArray(schema.orderItems.orderId, data.map((o) => o.id)),
          columns: { id: true, orderId: true, quantity: true, unitPrice: true, subtotal: true },
          with: { product: { columns: { name: true } } },
        })
      : [];
    return {
      total,
      limit,
      quotes: data.map((o) => ({
        id: o.id,
        orderNumber: o.orderNumber,
        createdAt: o.createdAt,
        clientName: o.quoteName ?? (o.client.businessName || o.client.name),
        paymentMethod: o.quotePaymentMethod,
        notes: o.notes,
        total: o.total,
        items: items
          .filter((i) => i.orderId === o.id)
          .map((i) => ({ id: i.id, name: i.product.name, quantity: i.quantity, unitPrice: i.unitPrice, subtotal: i.subtotal })),
      })),
    };
  },

  /** Quotes, orders to confirm and orders to deliver, oldest first. A register sale is CONFIRMED but already handed over. */
  async findWaiting() {
    const { orders } = schema;
    return db.query.orders.findMany({
      where: or(
        inArray(orders.status, ['QUOTE', 'PENDING']),
        and(eq(orders.status, 'CONFIRMED'), eq(orders.channel, 'DISTRIBUIDORA'), isNull(orders.cashSessionId)),
      ),
      orderBy: [asc(orders.createdAt), asc(orders.id)],
      columns: {
        id: true, orderNumber: true, quoteName: true, total: true, status: true, createdAt: true,
        channel: true, cashSessionId: true, deliveryRouteId: true,
      },
      with: { client: { columns: { name: true, businessName: true } } },
    });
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

  /** Product search for distributor checkout, with both list prices and no cost data. */
  async searchProductsForB2B(query: string) {
    const [defaultTier, mayoristaTier] = await Promise.all([
      db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.isDefault, true) }),
      db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.name, 'Mayorista') }),
    ]);
    const tierIds = [defaultTier?.id, mayoristaTier?.id].filter((id): id is string => !!id);

    const products = await db.query.products.findMany({
      where: and(eq(schema.products.isActive, true), query ? productSearchWhere(query) : undefined),
      limit: 100,
      orderBy: (p, { asc }) => asc(p.name),
      with: {
        inventory: { columns: { quantity: true } },
        prices: {
          where: tierIds.length ? inArray(schema.productPrices.priceTierId, tierIds) : sql`false`,
        },
      },
    });

    return products.map((p) => {
      const local = Number(p.prices.find((price) => price.priceTierId === defaultTier?.id)?.price);
      const wholesale = Number(p.prices.find((price) => price.priceTierId === mayoristaTier?.id)?.price);
      const localPrice = local > 0 ? local.toFixed(2) : null;
      const wholesalePrice = wholesale > 0 ? wholesale.toFixed(2) : null;
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        unitLabel: p.unitLabel,
        imageUrl: p.imageUrl,
        stock: p.inventory?.quantity ?? 0,
        price: wholesalePrice ?? localPrice,
        localPrice,
        wholesalePrice,
      };
    });
  },
};
