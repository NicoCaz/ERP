import { and, asc, desc, eq, inArray, lt, gte, ne, notInArray, sql, type SQL } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError, productSearchWhere } from './catalog';
import { inventoryService } from './inventory';
import { arcaService, reservePendingInvoice } from './arca';
import { NoCashSessionOpenError, lockOpenSession, openSessionWhere, type SalesChannel } from './cash-session';
import { PaymentMismatchError, PriceNotFoundError, assertSameSale, isClientRequestIdConflict, paymentsTotalCents, persistedSaleShape, ticketInvoice } from './orders';
import { hasExactCents, toCents, type SaleShape } from '$lib/checkout-guards';
import { argentineDayRangeUtc, shouldEmitInvoice } from '$lib/pos-invoicing';
import { applyOffersToCart } from '$lib/pos-offers';
import { round2 } from '$lib/utils';
import { NOT_SOLD_STATUSES } from '$lib/order-status';
import { isValidCashAmount } from '$lib/cash-session-guards';
import { isEligibleDebtClient } from '$lib/pos-debt';
import { ledgerService } from './ledger';
import { isVariableSku, posLineError } from '$lib/pos-sale-lines';

interface PosSaleItem {
  productId?: string;
  /** Portion sold by entered amount (QUESO-SUELTO / SALAME-SUELTO), quantity 1. */
  variableSku?: string;
  quantity: number;
  description?: string;
  unitPrice?: number;
  /** Per-unit surcharge added after offers; requires surchargeReason. */
  unitSurcharge?: number;
  surchargeReason?: string;
  wholesale?: boolean;
}
const POS_PAYMENT_METHODS = ['CASH', 'CARD', 'QR', 'ACCOUNT'] as const;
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
  if (raw == null || raw === '') return 0;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0 || n > 100) throw InvalidCardSurchargeError();
  return round2(n);
}

/**
 * Sale already booked under this idempotency key, shaped like createSale's result. It must be
 * the very same sale (register, lines, payments with surcharge, invoice owed), checked before
 * any ARCA call; a reserved PENDING invoice is awaited via ensureFacturaC (order row lock)
 * instead of emitting a second one.
 */
async function replaySale(clientRequestId: string, expected: SaleShape) {
  const order = await db.query.orders.findFirst({
    where: eq(schema.orders.clientRequestId, clientRequestId),
    with: {
      client: { columns: { name: true } },
      items: { with: { product: { columns: { name: true, sku: true, barcode: true } } } },
      payments: true,
      invoices: { orderBy: (i, { desc }) => desc(i.createdAt) },
      cashSession: { columns: { cajaNumber: true } },
    },
  });
  if (!order) return undefined;
  const persisted = persistedSaleShape(order, { price: 'listPrice', caja: true });
  // Same keys the request side uses: portions by sku, customer only on credit sales.
  persisted.items = persisted.items.map((it, k) => {
    const sku = order.items[k].product?.sku;
    return isVariableSku(sku) ? { ...it, productId: `variable:${sku}` } : it;
  });
  persisted.clientId = order.payments.some((p) => p.method === 'ACCOUNT') ? order.clientId : null;
  assertSameSale(persisted, expected);
  const { invoices, cashSession: _cashSession, ...rest } = order;
  const invoice = order.status !== 'CANCELLED' && invoices.some((i) => i.status === 'PENDING')
    ? await arcaService.ensureFacturaC(order.id)
    : (invoices.find((i) => i.status === 'ISSUED') ?? invoices[0]);
  return invoice ? { ...rest, invoice: ticketInvoice(invoice) } : rest;
}

export const posService = {
  async createSale(
    userId: string,
    input: {
      items: PosSaleItem[];
      payments: PosPayment[];
      emitInvoice?: boolean;
      cardSurchargePercent?: number;
      wholesale?: boolean;
      split?: boolean;
      cajaNumber?: number;
      clientRequestId?: string;
      /** Identified customer, only for ACCOUNT (credit) payments. */
      clientId?: string;
    },
  ) {
    assertPosPayments(input.payments);
    for (const item of input.items) {
      const error = posLineError(item);
      if (error) throw new BusinessError(error, 400, 'INVALID_SALE_ITEM');
    }
    const accountPayments = input.payments.filter((p) => p.method === 'ACCOUNT');
    if (accountPayments.length > 0 && !input.clientId) {
      throw new BusinessError('Para vender a cuenta corriente elegí un cliente identificado.', 400, 'ACCOUNT_CLIENT_REQUIRED');
    }
    if (input.clientId && accountPayments.length === 0) {
      throw new BusinessError('El cliente solo se indica en ventas a cuenta corriente.', 400, 'CLIENT_WITHOUT_ACCOUNT');
    }
    if (accountPayments.some((p) => !isValidCashAmount(p.amount, true))) {
      throw new BusinessError('El monto a cuenta corriente debe ser mayor a 0.', 400, 'INVALID_PAYMENT_AMOUNT');
    }
    const paidCents = paymentsTotalCents(input.payments);
    // La regla vive aca, no en el navegador: si entro un cobro que no es efectivo
    // el comprobante sale si o si, aunque el cliente no lo haya pedido (o lo haya
    // pedido en false). Con efectivo puro manda lo que eligio el operador.
    const emitsInvoice = shouldEmitInvoice(input.payments, input.emitInvoice);
    // Same surcharge rule as the payments inserted below.
    const surchargePercent = parseCardSurchargePercent(input.cardSurchargePercent);
    const surchargeOf = (p: PosPayment) => (p.method === 'CARD' ? round2((p.amount * surchargePercent) / 100) : 0);
    const replayExpected: SaleShape = {
      channel: 'LOCAL',
      cajaNumber: input.cajaNumber ?? 1,
      clientId: input.clientId ?? null,
      owesInvoice: emitsInvoice,
      // A product line without unitPrice cannot be proven equal: the replay is rejected (safe side).
      items: input.items.map((i) => ({
        productId: i.productId ?? (i.variableSku ? `variable:${i.variableSku}` : 'temp'),
        quantity: i.quantity,
        unitPriceCents: i.unitPrice !== undefined ? toCents(i.unitPrice) : null,
        tempDescription: i.productId || i.variableSku ? null : (i.description ?? null),
        surchargeCents: toCents(i.unitSurcharge ?? 0),
        surchargeReason: i.unitSurcharge ? i.surchargeReason!.trim() : null,
      })),
      payments: input.payments.map((p) => ({
        method: p.method,
        amountCents: toCents(round2(p.amount + surchargeOf(p))),
        surchargeCents: toCents(surchargeOf(p)),
      })),
    };
    if (input.clientRequestId) {
      const existing = await replaySale(input.clientRequestId, replayExpected);
      if (existing) return existing;
    }

    let replayed = false;
    const order = await db.transaction(async (tx: Tx) => {
      const session = await lockOpenSession(tx, 'LOCAL', input.cajaNumber ?? 1);
      if (!session) throw NoCashSessionOpenError();

      const consumidorFinal = await tx.query.clients.findFirst({
        where: and(eq(schema.clients.cuit, '00000000000'), eq(schema.clients.isActive, true)),
      });
      if (!consumidorFinal) throw new BusinessError('No se encontró el cliente Consumidor Final. Ejecutá el seed.', 500, 'CONSUMIDOR_FINAL_NOT_FOUND');

      // Debt only on an active, identified customer (never the anonymous Consumidor Final).
      let saleClientId = consumidorFinal.id;
      if (input.clientId) {
        const client = await tx.query.clients.findFirst({ where: eq(schema.clients.id, input.clientId) });
        if (!client || !isEligibleDebtClient(client)) {
          throw new BusinessError('El cliente para cuenta corriente no existe o está inactivo.', 400, 'INVALID_ACCOUNT_CLIENT');
        }
        saleClientId = client.id;
      }

      const defaultTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.isDefault, true),
      });
      if (!defaultTier) throw PriceNotFoundError('N/A');

      const wholesaleTier = await tx.query.priceTiers.findFirst({
        where: eq(schema.priceTiers.name, 'Mayorista'),
      });
      const tier = input.wholesale === true ? wholesaleTier : defaultTier;
      if (!tier) throw new BusinessError('No existe la lista de precios Mayorista.', 500, 'PRICE_TIER_NOT_FOUND');
      const tierIds = wholesaleTier ? [defaultTier.id, wholesaleTier.id] : [defaultTier.id];

      type CartLine = {
        product: { id: string } | null;
        productId: string;
        quantity: number;
        unitPrice: number;
        unitCost: number;
        description: string;
        isStockManaged: boolean;
        surchargeCents: number;
        surchargeReason: string | null;
      };
      // Catalog lines go through offers; free-amount and portion lines keep their entered price.
      const cart: CartLine[] = [];
      const fixedLines: CartLine[] = [];
      const byProduct = new Map<string, CartLine>();

      for (const item of input.items) {
        const resolvedProductId = item.productId;
        if (!Number.isInteger(item.quantity) || item.quantity < 1) {
          throw new BusinessError('La cantidad debe ser un entero mayor a 0.', 400, 'INVALID_QUANTITY');
        }

        // Porcion variable: producto estable sin stock, precio = monto ingresado.
        if (item.variableSku) {
          const product = await tx.query.products.findFirst({
            where: eq(schema.products.sku, item.variableSku),
            columns: { id: true, name: true, isActive: true, isStockManaged: true },
          });
          if (!product || !product.isActive || product.isStockManaged) throw PriceNotFoundError(item.variableSku);
          fixedLines.push({
            product: null,
            productId: product.id,
            quantity: 1,
            unitPrice: item.unitPrice!,
            unitCost: 0,
            description: product.name,
            isStockManaged: product.isStockManaged,
            surchargeCents: 0,
            surchargeReason: null,
          });
          continue;
        }

        // Producto temporal / monto suelto: nombre y precio libres sobre "Monto Ajuste"
        if (!resolvedProductId) {
          const montoAjuste = await tx.query.products.findFirst({
            where: eq(schema.products.sku, 'MONTO-AJUSTE'),
          });
          if (!montoAjuste) throw PriceNotFoundError('MONTO-AJUSTE');

          const price = item.unitPrice ?? 0;
          if (!hasExactCents(price) || round2(price) <= 0 || !item.description?.trim()) {
            throw new BusinessError('El producto temporal necesita nombre y precio mayor a 0.', 400, 'INVALID_TEMP_ITEM');
          }
          fixedLines.push({
            product: null,
            productId: montoAjuste.id,
            quantity: item.quantity,
            unitPrice: price,
            unitCost: 0,
            description: item.description,
            isStockManaged: false,
            surchargeCents: 0,
            surchargeReason: null,
          });
          continue;
        }

        if (byProduct.has(resolvedProductId)) {
          throw new BusinessError('El producto debe aparecer una sola vez en el carrito.', 400, 'DUPLICATE_PRODUCT');
        }
        const product = await tx.query.products.findFirst({
          where: eq(schema.products.id, resolvedProductId),
          columns: { name: true, isActive: true, isStockManaged: true },
        });
        if (product && !product.isActive) {
          throw new BusinessError(`El producto ${product.name} está inactivo.`, 400, 'PRODUCT_INACTIVE');
        }

        const prices = await tx.query.productPrices.findMany({
          where: and(
            eq(schema.productPrices.productId, resolvedProductId),
            inArray(schema.productPrices.priceTierId, tierIds),
          ),
        });
        const localPrice = Number(prices.find((p) => p.priceTierId === defaultTier.id)?.price);
        const wholesalePrice = Number(prices.find((p) => p.priceTierId === wholesaleTier?.id)?.price);
        const useWholesale = item.wholesale === true || (item.wholesale === undefined && input.wholesale === true);
        const listPrice = useWholesale && wholesalePrice > 0 ? wholesalePrice : localPrice;
        if (!product || !(listPrice > 0)) throw PriceNotFoundError(resolvedProductId);
        if (item.unitPrice !== undefined && toCents(item.unitPrice) !== toCents(listPrice)) {
          throw new BusinessError(
            `El precio de "${product.name}" cambió en el catálogo. Actualizá el carrito antes de cobrar.`,
            400,
            'INVALID_UNIT_PRICE',
          );
        }

        const unitCost = await inventoryService.getSaleCost(tx, resolvedProductId);
        const line = {
          product: { id: resolvedProductId },
          productId: resolvedProductId,
          quantity: item.quantity,
          unitPrice: listPrice,
          unitCost,
          description: item.description ?? product.name,
          isStockManaged: product.isStockManaged,
          surchargeCents: toCents(item.unitSurcharge ?? 0),
          surchargeReason: item.unitSurcharge ? item.surchargeReason!.trim() : null,
        };
        cart.push(line);
        byProduct.set(resolvedProductId, line);
      }

      const offers = await tx.query.offers.findMany({
        where: eq(schema.offers.isActive, true),
        with: { items: { orderBy: (item, { asc }) => asc(item.id) } },
        orderBy: (offer, { asc }) => [asc(offer.name), asc(offer.id)],
      });
      const activeMethods = [
        ...new Set(
          input.payments.filter((payment) => payment.amount > 0).map((payment) => payment.method),
        ),
      ];
      const { lines, total: offersTotal } = applyOffersToCart(
        cart,
        offers,
        activeMethods.length > 0 ? activeMethods : ['CASH'],
      );
      // The cashier's surcharge lands once per unit after offers; listPrice keeps the catalog price.
      const resolvedItems = [
        ...lines.map((line) => ({ ...line, base: byProduct.get(line.productId!)! })),
        ...fixedLines.map((base) => ({ ...base, base })),
      ].map(({ base, ...line }) => {
        const unitPrice = round2(line.unitPrice + base.surchargeCents / 100);
        return {
          productId: base.productId,
          quantity: line.quantity,
          description: line.description,
          listPrice: base.unitPrice,
          unitPrice,
          unitCost: base.unitCost,
          subtotal: round2(unitPrice * line.quantity),
          isStockManaged: base.isStockManaged,
          unitSurcharge: base.surchargeCents / 100,
          surchargeReason: base.surchargeReason,
        };
      });
      const extraCents =
        fixedLines.reduce((sum, l) => sum + toCents(l.unitPrice) * l.quantity, 0) +
        cart.reduce((sum, l) => sum + l.surchargeCents * l.quantity, 0);
      const total = (toCents(offersTotal) + extraCents) / 100;

      const [order] = await tx
        .insert(schema.orders)
        .values({
          clientId: saleClientId,
          priceTierId: tier.id,
          channel: 'LOCAL',
          cashSessionId: session.id,
          subtotal: String(total),
          total: String(total),
          status: 'CONFIRMED',
          clientRequestId: input.clientRequestId,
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
          unitSurcharge: String(item.unitSurcharge),
          surchargeReason: item.surchargeReason,
          priceChangedById: item.unitSurcharge > 0 ? userId : null,
        })),
      );

      // Only stock-managed products; decrementStock skips anything without known stock.
      const stockItems = resolvedItems
        .filter((i) => i.isStockManaged)
        .map((i) => ({ productId: i.productId, quantity: i.quantity }));
      if (stockItems.length > 0) {
        await inventoryService.decrementStock(tx, stockItems, `pos-sale:${order.id}`, userId);
      }

      // Procesar pagos (montos base, deben cubrir el total del pedido)
      if (paidCents !== toCents(total)) throw PaymentMismatchError(total, paidCents / 100);

      // Recargo por tarjeta: opcional y variable por venta desde caja (0..100%).
      for (const payment of input.payments) {
        const surcharge = surchargeOf(payment);
        await tx.insert(schema.payments).values({
          orderId: order.id,
          method: payment.method,
          amount: String(round2(payment.amount + surcharge)),
          surcharge: String(surcharge),
        });
        // Credit sale: same ledger entry as backoffice orders, inside this transaction.
        if (payment.method === 'ACCOUNT') {
          await ledgerService.charge(tx, saleClientId, payment.amount, order.id, { userId, cashSessionId: session.id });
        }
      }

      if (emitsInvoice) await reservePendingInvoice(tx, order.id, total);

      return tx.query.orders.findFirst({
        where: eq(schema.orders.id, order.id),
        with: {
          client: { columns: { name: true } },
          items: { with: { product: { columns: { name: true, sku: true, barcode: true } } } },
          payments: true,
        },
      });
    }).catch(async (err) => {
      if (input.clientRequestId && isClientRequestIdConflict(err)) {
        const existing = await replaySale(input.clientRequestId, replayExpected);
        if (existing) {
          replayed = true;
          return existing;
        }
      }
      throw err;
    });
    if (replayed) return order;

    if (order && emitsInvoice) {
      // Fuera de la transaccion a proposito: la venta ya esta cobrada y el stock
      // descontado. Si ARCA falla, la reserva PENDING pasa a ERROR y la venta
      // sobrevive — el ticket muestra el estado y el resumen la lista como
      // pendiente, en vez de perder la operacion en el mostrador.
      const invoice = await arcaService.ensureFacturaC(order.id);
      return invoice ? { ...order, invoice: ticketInvoice(invoice) } : order;
    }

    return order;
  },

  /**
   * Todas las ventas de un dia calendario argentino (las dos cajas y el backoffice;
   * `saleSource` las separa). Base de los resumenes diarios: `invoices` viene
   * incluido para poder separar las declaradas de las que no, sin una segunda
   * consulta. `argentineDayRangeUtc` valida la fecha.
   */
  /** Ventas de un día, o de `date` a `toDate` inclusive (resumen del mes). */
  async findSalesByDay(date: string, toDate = date, sourceWhere?: SQL) {
    const { from } = argentineDayRangeUtc(date);
    const { to } = argentineDayRangeUtc(toDate);

    return db.query.orders.findMany({
      where: and(
        sourceWhere,
        notInArray(schema.orders.status, [...NOT_SOLD_STATUSES]),
        gte(schema.orders.createdAt, from),
        lt(schema.orders.createdAt, to),
      ),
      orderBy: asc(schema.orders.orderNumber),
      with: {
        priceTier: { columns: { name: true, isDefault: true } },
        cashSession: { columns: { cajaNumber: true, channel: true } },
        items: { with: { product: { columns: { name: true, sku: true } } } },
        payments: true,
        invoices: true,
      },
    });
  },

  async searchProducts(query: string) {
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

    const [defaultTier, mayoristaTier] = await Promise.all([
      db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.isDefault, true) }),
      db.query.priceTiers.findFirst({ where: eq(schema.priceTiers.name, 'Mayorista') }),
    ]);
    const tierIds = [defaultTier?.id, mayoristaTier?.id].filter((id): id is string => !!id);

    const products = await db.query.products.findMany({
      where: and(eq(schema.products.isActive, true), productSearchWhere(query)),
      limit: 20,
      orderBy: [relevance, sql`length(${schema.products.sku})`, asc(schema.products.name)],
      with: {
        inventory: { columns: { quantity: true } },
        prices: {
          where: tierIds.length ? inArray(schema.productPrices.priceTierId, tierIds) : sql`false`,
        },
      },
    });

    return products.map((p) => {
      const stock = p.inventory?.quantity ?? 0;
      const price = p.prices.find((x) => x.priceTierId === defaultTier?.id);
      // null = sin precio mayorista: la caja cobra el de lista y lo avisa.
      const wholesale = p.prices.find((x) => x.priceTierId === mayoristaTier?.id);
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
        // numeric anidado viaja por json_agg y pierde los ceros ("2500.00" → "2500"): se re-formatea.
        price: price ? Number(price.price).toFixed(2) : null,
        wholesalePrice: wholesale ? Number(wholesale.price).toFixed(2) : null,
      };
    });
  },
  /** Ventas emitidas durante la sesión de caja (para ver/reimprimir tickets en el POS). */
  async getSessionSales(channel: SalesChannel = 'LOCAL', sessionId?: string, cajaNumber: number = 1) {
    const session = sessionId
      ? await db.query.cashSessions.findFirst({ where: eq(schema.cashSessions.id, sessionId) })
      : await db.query.cashSessions.findFirst({ where: openSessionWhere(channel, cajaNumber) });
    if (!session) return [];

    const orders = await db.query.orders.findMany({
      where: and(
        eq(schema.orders.cashSessionId, session.id),
        ne(schema.orders.status, 'CANCELLED'),
      ),
      orderBy: desc(schema.orders.createdAt),
      with: {
        client: { columns: { name: true } },
        items: { with: { product: { columns: { name: true, sku: true, barcode: true } } } },
        payments: true,
        invoices: true,
      },
    });

    return orders.map((o) => {
      const inv = o.invoices.find((i) => i.status === 'ISSUED') ?? o.invoices[0];
      return {
        id: o.id,
        orderNumber: o.orderNumber,
        client: o.client,
        total: o.total,
        channel: o.channel,
        status: o.status,
        createdAt: o.createdAt,
        items: o.items.map((it) => ({
          id: it.id,
          productId: it.productId,
          quantity: it.quantity,
          listPrice: it.listPrice,
          unitPrice: it.unitPrice,
          unitSurcharge: it.unitSurcharge,
          surchargeReason: it.surchargeReason,
          subtotal: it.subtotal,
          description: it.description,
          product: it.product,
        })),
        payments: o.payments.map((p) => ({
          id: p.id,
          method: p.method,
          amount: p.amount,
          surcharge: p.surcharge,
        })),
        invoice: inv
          ? {
              id: inv.id,
              status: inv.status,
              puntoDeVenta: inv.puntoDeVenta,
              numero: inv.numero,
              cae: inv.cae,
              caeVto: inv.caeVto ? inv.caeVto.toISOString() : null,
              isMock: inv.isMock,
              arcaErrorMsg: inv.arcaErrorMsg,
            }
          : undefined,
      };
    });
  },
};
