import { and, asc, count, desc, eq, gte, inArray, isNotNull, lt, ne, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { argentineDayRangeUtc, hasElectronicPayment } from '$lib/pos-invoicing';
import { round2 } from '$lib/utils';
import { summarizeCajas } from '$lib/day-report';
import { costBasis } from './estimated-cost';
import { debtCollectedSums } from './ledger';

const PAYMENT_METHODS = schema.paymentMethodEnum.enumValues;
const SEGMENTS = ['GOBIERNO', 'MAYORISTA', 'EFECTIVO', 'POSNET'] as const;
// Single source of truth for which orders count as sales (period and day totals).
const SOLD_STATUSES = ['CONFIRMED', 'DELIVERED'] as const;
export type DailySalesSegment = (typeof SEGMENTS)[number];

export const reportsService = {
  async getSalesSummary(from: string, to: string) {
    const inRange = and(
      inArray(schema.orders.status, [...SOLD_STATUSES]),
      gte(schema.orders.createdAt, argentineDayRangeUtc(from).from),
      lt(schema.orders.createdAt, argentineDayRangeUtc(to).to),
    );
    const revenue = sql<string>`sum(${schema.orderItems.subtotal})`;
    const basis = costBasis().as('cost_basis');
    const unitCost = sql`coalesce(nullif(${schema.orderItems.unitCost}, 0), ${basis.estimate}, 0)`;
    const isEstimated = sql`(${schema.orderItems.unitCost} = 0 or ${basis.realSince} is null or ${schema.orders.createdAt} < ${basis.realSince})`;

    const [salesCount, products, payments] = await Promise.all([
      db.$count(schema.orders, inRange),
      db
        .select({
          productId: schema.orderItems.productId,
          name: schema.products.name,
          unitsSold: sql<number>`sum(${schema.orderItems.quantity})::int`,
          revenue,
          cost: sql<string>`sum(${unitCost} * ${schema.orderItems.quantity})`,
          estimatedCost: sql<string>`coalesce(sum(${unitCost} * ${schema.orderItems.quantity}) filter (where ${isEstimated}), 0)`,
          uncostedRevenue: sql<string>`coalesce(sum(${schema.orderItems.subtotal}) filter (where ${unitCost} = 0), 0)`,
        })
        .from(schema.orderItems)
        .innerJoin(schema.orders, eq(schema.orderItems.orderId, schema.orders.id))
        .innerJoin(schema.products, eq(schema.orderItems.productId, schema.products.id))
        .innerJoin(basis, eq(basis.productId, schema.orderItems.productId))
        .where(inRange)
        .groupBy(schema.orderItems.productId, schema.products.name)
        .orderBy(desc(revenue)),
      db
        .select({ method: schema.payments.method, total: sql<string>`sum(${schema.payments.amount})`, count: count() })
        .from(schema.payments)
        .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
        .where(inRange)
        .groupBy(schema.payments.method),
    ]);

    const totalRevenue = products.reduce((sum, p) => sum + Number(p.revenue), 0);
    const totalCost = products.reduce((sum, p) => sum + Number(p.cost), 0);
    const grossProfit = totalRevenue - totalCost;
    const averageTicket = salesCount > 0 ? round2(totalRevenue / salesCount) : 0;
    const marginPercent = totalRevenue > 0 ? round2((grossProfit / totalRevenue) * 100) : 0;

    const byMethod = new Map(payments.map((p) => [p.method, p]));
    const byPaymentMethod = PAYMENT_METHODS.map((method) => ({
      method,
      total: Number(byMethod.get(method)?.total ?? 0).toFixed(2),
      count: byMethod.get(method)?.count ?? 0,
    }));

    const topProducts = products.slice(0, 20).map((p) => {
      const rev = Number(p.revenue);
      const cost = Number(p.cost);
      return {
        productId: p.productId,
        name: p.name,
        unitsSold: p.unitsSold,
        revenue: rev.toFixed(2),
        cost: cost.toFixed(2),
        costEstimated: Number(p.estimatedCost) > 0,
        margin: (rev > 0 ? round2(((rev - cost) / rev) * 100) : 0).toFixed(2),
      };
    });

    return {
      totalRevenue: totalRevenue.toFixed(2),
      totalCost: totalCost.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      marginPercent: marginPercent.toFixed(2),
      estimatedCost: round2(products.reduce((sum, p) => sum + Number(p.estimatedCost), 0)),
      uncostedRevenue: round2(products.reduce((sum, p) => sum + Number(p.uncostedRevenue), 0)),
      averageTicket: averageTicket.toFixed(2),
      salesCount,
      byPaymentMethod,
      topProducts,
    };
  },

  // Desglose diario completo caja por caja + resumen por segmentos
  async getDailySalesBreakdown(date: string) {
    const { from, to } = argentineDayRangeUtc(date);

    const [orders, daySessions, dayDebtCollections] = await Promise.all([
      db.query.orders.findMany({
        where: and(
          inArray(schema.orders.status, [...SOLD_STATUSES]),
          gte(schema.orders.createdAt, from),
          lt(schema.orders.createdAt, to),
        ),
        orderBy: asc(schema.orders.orderNumber),
        with: {
          priceTier: { columns: { name: true, isDefault: true } },
          cashSession: {
            columns: {
              id: true,
              cajaNumber: true,
              channel: true,
              status: true,
              openingCash: true,
              closingCash: true,
              openedAt: true,
              closedAt: true,
            },
            with: {
              user: { columns: { username: true } },
              movements: true,
            },
          },
          items: {
            columns: {
              productId: true,
              quantity: true,
              unitPrice: true,
              unitCost: true,
              subtotal: true,
              description: true,
            },
            with: { product: { columns: { id: true, name: true, sku: true } } },
          },
          payments: true,
          invoices: { columns: { status: true } },
        },
      }),
      db.query.cashSessions.findMany({
        where: and(
          gte(schema.cashSessions.openedAt, from),
          lt(schema.cashSessions.openedAt, to),
        ),
        with: {
          user: { columns: { username: true } },
          movements: true,
        },
      }),
      db.query.accountTransactions.findMany({
        where: and(
          eq(schema.accountTransactions.type, 'PAYMENT'),
          isNotNull(schema.accountTransactions.cashSessionId),
          gte(schema.accountTransactions.createdAt, from),
          lt(schema.accountTransactions.createdAt, to),
        ),
        columns: { amount: true, cashSessionId: true, paymentMethod: true },
        with: {
          cashSession: {
            columns: {
              id: true,
              cajaNumber: true,
              channel: true,
              status: true,
              openingCash: true,
              closingCash: true,
              openedAt: true,
              closedAt: true,
            },
            with: {
              user: { columns: { username: true } },
              movements: true,
            },
          },
        },
      }),
    ]);

    // Unificar sesiones activas en el rango + sesiones referenciadas por órdenes o cobros de deuda.
    const sessionMap = new Map<string, (typeof daySessions)[number]>();
    for (const s of daySessions) {
      sessionMap.set(s.id, s);
    }
    for (const o of orders) {
      const sess = (o as any).cashSession;
      if (sess && !sessionMap.has(sess.id)) {
        sessionMap.set(sess.id, sess as (typeof daySessions)[number]);
      }
    }
    for (const d of dayDebtCollections) {
      const sess = (d as any).cashSession;
      if (sess && !sessionMap.has(sess.id)) {
        sessionMap.set(sess.id, sess as (typeof daySessions)[number]);
      }
    }
    // An overnight shift spans two report days: its closing count is checked against ALL the
    // cash sales and cash debt collections it took (same rule as the close modal).
    const sessionIds = [...sessionMap.keys()];
    const [lifetimeCash, lifetimeDebt] = sessionIds.length
      ? await Promise.all([
          db
            .select({
              sessionId: schema.orders.cashSessionId,
              total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)`,
            })
            .from(schema.payments)
            .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
            .where(
              and(
                inArray(schema.orders.cashSessionId, sessionIds),
                ne(schema.orders.status, 'CANCELLED'),
                eq(schema.payments.method, 'CASH'),
              ),
            )
            .groupBy(schema.orders.cashSessionId),
          db
            .select({
              sessionId: schema.accountTransactions.cashSessionId,
              ...debtCollectedSums,
            })
            .from(schema.accountTransactions)
            .where(
              and(
                inArray(schema.accountTransactions.cashSessionId, sessionIds),
                eq(schema.accountTransactions.type, 'PAYMENT'),
              ),
            )
            .groupBy(schema.accountTransactions.cashSessionId),
        ])
      : [[], []];
    const cashBySession = new Map(lifetimeCash.map((r) => [r.sessionId, Number(r.total)]));
    const debtBySession = new Map(lifetimeDebt.map((r) => [r.sessionId, r]));
    const allSessions = Array.from(sessionMap.values(), (s) => ({
      ...s,
      sessionCashTotal: cashBySession.get(s.id) ?? 0,
      sessionDebtCollected: Number(debtBySession.get(s.id)?.cash ?? 0),
      sessionDebtQr: Number(debtBySession.get(s.id)?.qr ?? 0),
    }));
    const totalDebtCollected = round2(
      dayDebtCollections.reduce((sum, t) => (t.paymentMethod === 'QR' ? sum : sum - Number(t.amount)), 0),
    );

    // Same cost rule as getSalesSummary: saved cost, else today's estimate.
    const productIds = [...new Set(orders.flatMap((o) => o.items.map((i) => i.productId)))];
    const basis = new Map(
      productIds.length
        ? (await costBasis().where(inArray(schema.products.id, productIds))).map((b) => [b.productId, b])
        : [],
    );
    const costedOrders = orders.map((o) => ({
      ...o,
      items: o.items.map((i) => {
        const b = basis.get(i.productId);
        const saved = Number(i.unitCost);
        return {
          ...i,
          unitCost: saved > 0 ? saved : Number(b?.estimate ?? 0),
          costEstimated: !(saved > 0) || !b?.realSince || o.createdAt < b.realSince,
        };
      }),
    }));

    // Resumen caja por caja
    const summary = summarizeCajas(costedOrders as any, allSessions);

    // Segmentos tradicionales (por compatibilidad)
    const totals = new Map<DailySalesSegment, { total: number; count: number }>();
    for (const order of orders) {
      const amount = Number(order.total);
      const autoInvoiced = order.channel === 'LOCAL' && hasElectronicPayment(order.payments);
      const issuedInvoice = order.invoices.some((i) => i.status === 'ISSUED');

      let segment: DailySalesSegment;
      if (issuedInvoice && !autoInvoiced) {
        segment = 'GOBIERNO';
      } else if (!order.priceTier?.isDefault) {
        segment = 'MAYORISTA';
      } else if (order.payments.some((p) => p.method === 'CASH')) {
        segment = 'EFECTIVO';
      } else {
        segment = 'POSNET';
      }

      const current = totals.get(segment) ?? { total: 0, count: 0 };
      totals.set(segment, { total: current.total + amount, count: current.count + 1 });
    }

    const segments = SEGMENTS.map((segment) => {
      const entry = totals.get(segment) ?? { total: 0, count: 0 };
      return { segment, total: entry.total.toFixed(2), count: entry.count };
    });

    return {
      date,
      totalDebtCollected,
      segments,
      ...summary,
    };
  },
};
