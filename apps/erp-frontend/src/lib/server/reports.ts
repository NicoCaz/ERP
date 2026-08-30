import { and, gte, inArray, lte } from 'drizzle-orm';
import { db, schema } from './db';
import { hasElectronicPayment } from '$lib/pos-invoicing';

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

export interface SalesSummary {
  totalRevenue: string;
  totalCost: string;
  grossProfit: string;
  marginPercent: string;
  averageTicket: string;
  salesCount: number;
  byPaymentMethod: Array<{ method: string; total: string; count: number }>;
  topProducts: Array<{
    productId: string;
    name: string;
    unitsSold: number;
    revenue: string;
    cost: string;
    margin: string;
  }>;
}

const PAYMENT_METHODS = schema.paymentMethodEnum.enumValues;

export type DailySalesSegment = 'GOBIERNO' | 'MAYORISTA' | 'EFECTIVO' | 'POSNET';

export interface DailySalesBreakdown {
  date: string;
  segments: Array<{ segment: DailySalesSegment; total: string; count: number }>;
  totalRevenue: string;
  salesCount: number;
}

export const reportsService = {
  async getSalesSummary(from: string, to: string): Promise<SalesSummary> {
    const fromDate = new Date(from);
    const toDate = endOfDay(to);

    const orders = await db.query.orders.findMany({
      where: and(
        inArray(schema.orders.status, ['CONFIRMED', 'DELIVERED']),
        gte(schema.orders.createdAt, fromDate),
        lte(schema.orders.createdAt, toDate),
      ),
      with: {
        items: { with: { product: { columns: { name: true } } } },
        payments: true,
      },
    });

    let totalRevenue = 0;
    let totalCost = 0;

    const productMap = new Map<
      string,
      { name: string; unitsSold: number; revenue: number; cost: number }
    >();
    const paymentMethodTotals = new Map<string, { total: number; count: number }>();

    for (const order of orders) {
      for (const item of order.items) {
        const subtotal = Number(item.subtotal);
        const itemCost = Number(item.unitCost) * item.quantity;

        totalRevenue += subtotal;
        totalCost += itemCost;

        const existing = productMap.get(item.productId);
        if (existing) {
          existing.unitsSold += item.quantity;
          existing.revenue += subtotal;
          existing.cost += itemCost;
        } else {
          productMap.set(item.productId, {
            name: item.product.name,
            unitsSold: item.quantity,
            revenue: subtotal,
            cost: itemCost,
          });
        }
      }

      for (const payment of order.payments) {
        const current = paymentMethodTotals.get(payment.method) ?? { total: 0, count: 0 };
        paymentMethodTotals.set(payment.method, {
          total: current.total + Number(payment.amount),
          count: current.count + 1,
        });
      }
    }

    const grossProfit = totalRevenue - totalCost;
    const salesCount = orders.length;
    const averageTicket = salesCount > 0 ? Math.round((totalRevenue / salesCount) * 100) / 100 : 0;
    const marginPercent = totalRevenue > 0 ? Math.round((grossProfit / totalRevenue) * 100 * 100) / 100 : 0;

    const byPaymentMethod = PAYMENT_METHODS.map((method) => {
      const entry = paymentMethodTotals.get(method) ?? { total: 0, count: 0 };
      return { method, total: entry.total.toFixed(2), count: entry.count };
    });

    const topProducts = [...productMap.entries()]
      .sort((a, b) => b[1].revenue - a[1].revenue)
      .slice(0, 20)
      .map(([productId, data]) => {
        const margin = data.revenue > 0 ? Math.round(((data.revenue - data.cost) / data.revenue) * 100 * 100) / 100 : 0;
        return {
          productId,
          name: data.name,
          unitsSold: data.unitsSold,
          revenue: data.revenue.toFixed(2),
          cost: data.cost.toFixed(2),
          margin: margin.toFixed(2),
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
  async getDailySalesBreakdown(date: string): Promise<DailySalesBreakdown> {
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

    const segments = (['GOBIERNO', 'MAYORISTA', 'EFECTIVO', 'POSNET'] as DailySalesSegment[]).map(
      (segment) => {
        const entry = totals.get(segment) ?? { total: 0, count: 0 };
        return { segment, total: entry.total.toFixed(2), count: entry.count };
      },
    );

    return {
      date,
      segments,
      totalRevenue: totalRevenue.toFixed(2),
      salesCount: orders.length,
    };
  },
};
