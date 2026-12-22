import { and, asc, eq, gte, inArray, lt, notInArray, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { argentineDayRangeUtc, todayInArgentina } from '$lib/pos-invoicing';
import { NOT_SOLD_STATUSES } from '$lib/order-status';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const date = todayInArgentina();
	const { from, to } = argentineDayRangeUtc(date);
	const todaySales = and(
		gte(schema.orders.createdAt, from),
		lt(schema.orders.createdAt, to),
		notInArray(schema.orders.status, [...NOT_SOLD_STATUSES])
	);
	const active = inArray(schema.orders.status, ['PENDING', 'CONFIRMED']);

	// Agregados completos en DB; solo las listas operativas tienen límite.
	const [sales, payments, activeOrdersCount, pendingOrders, openSessions, criticalStock] = await Promise.all([
		db.select({ total: sql<string>`coalesce(sum(${schema.orders.total}), 0)` })
			.from(schema.orders).where(todaySales),
		db.select({
			collected: sql<string>`coalesce(sum(${schema.payments.amount}) filter (where ${schema.payments.method} <> 'ACCOUNT'), 0)`,
			account: sql<string>`coalesce(sum(${schema.payments.amount}) filter (where ${schema.payments.method} = 'ACCOUNT'), 0)`
		}).from(schema.payments)
			.innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
			.where(todaySales),
		db.$count(schema.orders, active),
		db.query.orders.findMany({
			where: active,
			orderBy: [asc(schema.orders.createdAt), asc(schema.orders.id)],
			limit: 8,
			columns: { id: true, orderNumber: true, total: true, status: true, createdAt: true },
			with: { client: { columns: { name: true, businessName: true } } }
		}),
		db.query.cashSessions.findMany({
			where: eq(schema.cashSessions.status, 'OPEN'),
			columns: { id: true, channel: true, cajaNumber: true, openedAt: true },
			orderBy: asc(schema.cashSessions.openedAt)
		}),
		db.select({
			// Never loaded is not out of stock: counted apart so the alert means something.
			count: sql<number>`count(*) filter (where ${schema.inventory.quantity} <= greatest(${schema.products.minStock}, 0))::int`,
			uncounted: sql<number>`count(*) filter (where ${schema.inventory.id} is null)::int`
		}).from(schema.products)
			.leftJoin(schema.inventory, eq(schema.inventory.productId, schema.products.id))
			.where(and(eq(schema.products.isActive, true), eq(schema.products.isStockManaged, true)))
	]);

	return {
		date,
		todaySalesTotal: Number(sales[0]?.total ?? 0),
		// Cobrado y fiado corresponden a las ventas del día, igual que el resumen de cajas.
		todayPaymentsTotal: Number(payments[0]?.collected ?? 0),
		todayAccountTotal: Number(payments[0]?.account ?? 0),
		activeOrdersCount,
		pendingOrders,
		openSessions,
		criticalStockCount: criticalStock[0]?.count ?? 0,
		uncountedStockCount: criticalStock[0]?.uncounted ?? 0
	};
};
