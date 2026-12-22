import { and, asc, eq, gte, inArray, isNull, lt, notInArray, or, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { debtorService } from '$lib/server/deudores';
import { inventoryService } from '$lib/server/inventory';
import { argentineDayRangeUtc, todayInArgentina } from '$lib/pos-invoicing';
import { isLeftOpen, sameTimeLastWeek, stockAlerts } from '$lib/home';
import { NOT_SOLD_STATUSES } from '$lib/order-status';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const now = new Date();
	const date = todayInArgentina(now);
	const { from, to } = argentineDayRangeUtc(date);
	const lastWeek = sameTimeLastWeek(now);
	const { orders } = schema;
	const soldBetween = (start: Date, end: Date) => and(
		gte(orders.createdAt, start),
		lt(orders.createdAt, end),
		notInArray(orders.status, [...NOT_SOLD_STATUSES])
	);
	const salesTotal = (start: Date, end: Date) =>
		db.select({ total: sql<string>`coalesce(sum(${orders.total}), 0)` }).from(orders).where(soldBetween(start, end));
	// A register sale is CONFIRMED but already handed over: only office orders wait for delivery.
	const waiting = or(
		inArray(orders.status, ['QUOTE', 'PENDING']),
		and(eq(orders.status, 'CONFIRMED'), eq(orders.channel, 'DISTRIBUIDORA'), isNull(orders.cashSessionId))
	);

	const [sales, salesLastWeek, payments, pendingOrders, openSessions, restock, debtors] = await Promise.all([
		salesTotal(from, to),
		salesTotal(lastWeek.from, lastWeek.to),
		db.select({
			collected: sql<string>`coalesce(sum(${schema.payments.amount}) filter (where ${schema.payments.method} <> 'ACCOUNT'), 0)`,
			account: sql<string>`coalesce(sum(${schema.payments.amount}) filter (where ${schema.payments.method} = 'ACCOUNT'), 0)`
		}).from(schema.payments)
			.innerJoin(orders, eq(schema.payments.orderId, orders.id))
			.where(soldBetween(from, to)),
		// Not cut: the list is short by definition, and the card totals come from it.
		db.query.orders.findMany({
			where: waiting,
			orderBy: [asc(orders.createdAt), asc(orders.id)],
			columns: { id: true, orderNumber: true, total: true, status: true, createdAt: true },
			with: { client: { columns: { name: true, businessName: true } } }
		}),
		db.query.cashSessions.findMany({
			where: eq(schema.cashSessions.status, 'OPEN'),
			columns: { id: true, channel: true, cajaNumber: true, openedAt: true },
			orderBy: asc(schema.cashSessions.openedAt)
		}),
		inventoryService.getRestockSuggestions(now),
		debtorService.list()
	]);

	const { runningOut, uncounted } = stockAlerts(restock);
	const owing = debtors.filter((d) => d.balance > 0);
	const quotes = pendingOrders.filter((o) => o.status === 'QUOTE');

	return {
		date,
		todaySalesTotal: Number(sales[0]?.total ?? 0),
		lastWeekSalesTotal: Number(salesLastWeek[0]?.total ?? 0),
		// Cobrado y fiado corresponden a las ventas del día, igual que el resumen de cajas.
		todayPaymentsTotal: Number(payments[0]?.collected ?? 0),
		todayAccountTotal: Number(payments[0]?.account ?? 0),
		owedTotal: owing.reduce((sum, d) => sum + d.balance, 0),
		owingCount: owing.length,
		pendingOrders,
		quotesCount: quotes.length,
		quotesTotal: quotes.reduce((sum, o) => sum + Number(o.total), 0),
		openSessions: openSessions.map((s) => ({ ...s, leftOpen: isLeftOpen(s.openedAt, now) })),
		runningOutCount: runningOut.length,
		runningOut: runningOut.slice(0, 6).map(({ id, name, stock, sold }) => ({ id, name, stock, sold })),
		uncountedCount: uncounted
	};
};
