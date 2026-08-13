import { Injectable } from '@nestjs/common';
import { Prisma, OrderStatus, PaymentMethod } from '@sede/database';
import { DatabaseService } from '../database/database.service';

export interface SalesSummary {
  totalRevenue: string;
  totalCost: string;
  grossProfit: string;
  marginPercent: string;
  averageTicket: string;
  salesCount: number;
  byPaymentMethod: Record<string, string>;
  topProducts: Array<{
    productId: string;
    name: string;
    unitsSold: number;
    revenue: string;
    cost: string;
    margin: string;
  }>;
}

@Injectable()
export class ReportsService {
  constructor(private readonly db: DatabaseService) {}

  async getSalesSummary(from: string, to: string): Promise<SalesSummary> {
    const fromDate = new Date(from);
    const toDate = new Date(to);

    const orders = await this.db.order.findMany({
      where: {
        status: { not: OrderStatus.CANCELLED },
        createdAt: { gte: fromDate, lte: toDate },
      },
      include: {
        items: {
          include: { product: { select: { name: true } } },
        },
        payments: true,
      },
    });

    const zero = new Prisma.Decimal(0);
    let totalRevenue = zero;
    let totalCost = zero;

    const productMap = new Map<string, {
      name: string;
      unitsSold: number;
      revenue: Prisma.Decimal;
      cost: Prisma.Decimal;
    }>();

    const paymentMethodTotals = new Map<string, Prisma.Decimal>();

    for (const order of orders) {
      for (const item of order.items) {
        const subtotal = item.subtotal;
        const itemCost = item.unitCost.mul(item.quantity);

        totalRevenue = totalRevenue.add(subtotal);
        totalCost = totalCost.add(itemCost);

        const existing = productMap.get(item.productId);
        if (existing) {
          existing.unitsSold += item.quantity;
          existing.revenue = existing.revenue.add(subtotal);
          existing.cost = existing.cost.add(itemCost);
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
        const current = paymentMethodTotals.get(payment.method) ?? zero;
        paymentMethodTotals.set(payment.method, current.add(payment.amount));
      }
    }

    const grossProfit = totalRevenue.sub(totalCost);
    const salesCount = orders.length;
    const averageTicket = salesCount > 0
      ? totalRevenue.div(salesCount).toDecimalPlaces(2)
      : zero;
    const marginPercent = totalRevenue.gt(0)
      ? grossProfit.div(totalRevenue).mul(100).toDecimalPlaces(2)
      : zero;

    const byPaymentMethod: Record<string, string> = {};
    for (const method of Object.values(PaymentMethod)) {
      byPaymentMethod[method] = (paymentMethodTotals.get(method) ?? zero).toFixed(2);
    }

    const topProducts = [...productMap.entries()]
      .sort((a, b) => b[1].revenue.cmp(a[1].revenue))
      .slice(0, 20)
      .map(([productId, data]) => {
        const margin = data.revenue.gt(0)
          ? data.revenue.sub(data.cost).div(data.revenue).mul(100).toDecimalPlaces(2)
          : zero;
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
  }
}
