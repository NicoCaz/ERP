import { and, count, desc, eq, gte, inArray, lte, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { hasElectronicPayment } from '$lib/pos-invoicing';
import { round2 } from '$lib/utils';
import { endOfDay } from './date';

const PAYMENT_METHODS = schema.paymentMethodEnum.enumValues;
const SEGMENTS = ['GOBIERNO', 'MAYORISTA', 'EFECTIVO', 'POSNET'] as const;
export type DailySalesSegment = (typeof SEGMENTS)[number];

export const reportsService = {
  async getSalesSummary(from: string, to: string) {
    const inRange = and(
      inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
      gte(schema.orders.createdAt, new Date(from)),
      lte(schema.orders.createdAt, endOfDay(to)),
    );
    const revenue = sql<string>`sum(${schema.orderItems.subtotal})`;

    const [salesCount, products, payments] = await Promise.all([
      db.$count(schema.orders, inRange),
      db
        .select({
          productId: schema.orderItems.productId,
          name: schema.products.name,
          unitsSold: sql<number>`sum(${schema.orderItems.quantity})::int`,
          revenue,
          cost: sql<string>`sum(${schema.orderItems.unitCost} * ${schema.orderItems.quantity})`,
        })
        .from(schema.orderItems)
        .innerJoin(schema.orders, eq(schema.orderItems.orderId, schema.orders.id))
        .innerJoin(schema.products, eq(schema.orderItems.productId, schema.products.id))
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
        margin: (rev > 0 ? round2(((rev - cost) / rev) * 100) : 0).toFixed(2),
      };
    });

    return {
      totalRevenue: totalRevenue.toFixed(2),
      totalCost: totalCost.toFixed(2),
      grossProfit: grossProfit.toFixed(2),
      marginPercent: marginPercent.toFixed(2),
      averageTicket: averageTicket.toFixed(2),
      salesCount,
      byPaymentMethod,
      topProducts,
    };
  },

  // Clasifica cada venta del día en UN segmento excluyente, en orden de prioridad:
  // 1) facturada a gobierno (tiene Invoice) 2) mayorista (tier no-default) 3) efectivo 4) posnet (resto)
  async getDailySalesBreakdown(date: string) {
    const fromDate = new Date(date);
    const toDate = endOfDay(date);

    const orders = await db.query.orders.findMany({
      where: and(
        inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
        gte(schema.orders.createdAt, fromDate),
        lte(schema.orders.createdAt, toDate),
      ),
      with: {
        priceTier: true,
        invoices: { columns: { status: true } },
        payments: { columns: { method: true, amount: true } },
      },
    });

    const totals = new Map<DailySalesSegment, { total: number; count: number }>();
    let totalRevenue = 0;

    for (const order of orders) {
      const amount = Number(order.total);
      totalRevenue += amount;

      // "Facturado (Gobierno)" identifica la venta que se facturó PORQUE el cliente
      // lo pidió. Desde que la caja local factura sola todo cobro electrónico, la
      // sola presencia de un comprobante ya no alcanza: sin esta salvedad, cada
      // venta con tarjeta o QR caería acá y POSNET quedaría en cero.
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
      segments,
      totalRevenue: totalRevenue.toFixed(2),
      salesCount: orders.length,
    };
  },
};
