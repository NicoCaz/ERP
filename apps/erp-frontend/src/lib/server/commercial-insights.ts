// Read-only loader for /reportes/inteligencia: DB + weather in, pure model out.
import { and, eq, gte, inArray, isNotNull, lt, ne, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { SOLD_STATUSES } from './reports';
import { getWeather } from './weather';
import { argentineDayRangeUtc, todayInArgentina } from '$lib/pos-invoicing';
import { buildCommercialInsights, type CommercialInsights, type ModelItem, type Segment } from '$lib/commercial-model';

const CACHE_MS = 30 * 60 * 1000;
const UNAVAILABLE_CACHE_MS = 5 * 60 * 1000;
const HISTORY_DAYS = 92;
const HEALTH_DAYS = 30;

const { orders, orderItems, products, categories, priceTiers, inventory, expenses, cashSessions, cashMovements, payments, accountTransactions } = schema;
// Naive UTC timestamp -> Argentine wall clock.
const art = sql`(${orders.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires'`;
const artDate = sql<string>`to_char(${art}, 'YYYY-MM-DD')`;

async function load(segment: Segment, todayIso: string): Promise<CommercialInsights> {
	// Outside the transaction: never hold a pool connection while waiting on the network.
	const weather = await getWeather();
	const since = argentineDayRangeUtc(todayIso).from;
	since.setUTCDate(since.getUTCDate() - HISTORY_DAYS);
	const since30 = argentineDayRangeUtc(todayIso).from;
	since30.setUTCDate(since30.getUTCDate() - HEALTH_DAYS);
	const until = argentineDayRangeUtc(todayIso).to;

	// One connection, one query at a time: the 10-connection pool belongs to the POS.
	const rows = await db.transaction(async (tx) => {
		await tx.execute(sql`SET LOCAL TRANSACTION READ ONLY`);
		await tx.execute(sql`SET LOCAL statement_timeout = '5000'`);

		const recent = and(
			inArray(orders.status, [...SOLD_STATUSES]),
			gte(orders.createdAt, since),
			lt(orders.createdAt, until),
		);
		const sales = await tx
			.select({
				id: orders.id,
				date: artDate,
				hour: sql<number>`extract(hour from ${art})::int`,
				minute: sql<number>`extract(minute from ${art})::int`,
				total: orders.total,
				isDefaultTier: priceTiers.isDefault,
			})
			.from(orders)
			.innerJoin(priceTiers, eq(orders.priceTierId, priceTiers.id))
			.where(recent);

		const items = await tx
			.select({
				orderId: orderItems.orderId,
				productId: orderItems.productId,
				sku: products.sku,
				name: products.name,
				categoryName: categories.name,
				qty: orderItems.quantity,
				unitPrice: orderItems.unitPrice,
				unitCost: orderItems.unitCost,
				subtotal: orderItems.subtotal,
			})
			.from(orderItems)
			.innerJoin(orders, eq(orderItems.orderId, orders.id))
			.innerJoin(products, eq(orderItems.productId, products.id))
			.innerJoin(categories, eq(products.categoryId, categories.id))
			.where(recent);

		const invCosts = await tx
			.select({ productId: inventory.productId, avgCost: inventory.avgCost })
			.from(inventory);

		const expRows = await tx
			.select({
				date: sql<string>`to_char((${expenses.date} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD')`,
				category: expenses.category,
				amount: expenses.amount,
			})
			.from(expenses)
			.where(and(eq(expenses.status, 'ACTIVE'), gte(expenses.date, since30), lt(expenses.date, until)));

		const sessions = await tx
			.select({
				id: cashSessions.id,
				channel: cashSessions.channel,
				cajaNumber: cashSessions.cajaNumber,
				openingCash: cashSessions.openingCash,
				closingCash: cashSessions.closingCash,
			})
			.from(cashSessions)
			.where(
				and(
					eq(cashSessions.status, 'CLOSED'),
					isNotNull(cashSessions.closingCash),
					gte(cashSessions.openedAt, since30),
					lt(cashSessions.openedAt, until),
				),
			);

		const sessionIds = sessions.map((s) => s.id);
		const cashSalesRows = sessionIds.length
			? await tx
					.select({ sessionId: orders.cashSessionId, total: sql<string>`coalesce(sum(${payments.amount}), 0)` })
					.from(payments)
					.innerJoin(orders, eq(payments.orderId, orders.id))
					.where(and(inArray(orders.cashSessionId, sessionIds), ne(orders.status, 'CANCELLED'), eq(payments.method, 'CASH')))
					.groupBy(orders.cashSessionId)
			: [];

		const debtRows = sessionIds.length
			? await tx
					.select({ sessionId: accountTransactions.cashSessionId, total: sql<string>`coalesce(sum(-${accountTransactions.amount}), 0)` })
					.from(accountTransactions)
					.where(and(inArray(accountTransactions.cashSessionId, sessionIds), eq(accountTransactions.type, 'PAYMENT')))
					.groupBy(accountTransactions.cashSessionId)
			: [];

		const movRows = sessionIds.length
			? await tx
					.select({ sessionId: cashMovements.cashSessionId, total: sql<string>`coalesce(sum(${cashMovements.amount}), 0)` })
					.from(cashMovements)
					.where(and(inArray(cashMovements.cashSessionId, sessionIds), eq(cashMovements.status, 'ACTIVE')))
					.groupBy(cashMovements.cashSessionId)
			: [];

		return { sales, items, invCosts, expRows, sessions, cashSalesRows, debtRows, movRows };
	});

	const itemsByOrder = new Map<string, ModelItem[]>();
	for (const { orderId, unitPrice, unitCost, subtotal, ...rest } of rows.items) {
		const item: ModelItem = {
			...rest,
			unitPrice: Number(unitPrice),
			unitCost: Number(unitCost),
			subtotal: Number(subtotal),
		};
		const list = itemsByOrder.get(orderId);
		if (list) list.push(item);
		else itemsByOrder.set(orderId, [item]);
	}

	const currentAvgCosts: Record<string, number> = {};
	for (const c of rows.invCosts) currentAvgCosts[c.productId] = Number(c.avgCost);

	const cashBySession = new Map(rows.cashSalesRows.map((r) => [r.sessionId, Number(r.total)]));
	const debtBySession = new Map(rows.debtRows.map((r) => [r.sessionId, Number(r.total)]));
	const movBySession = new Map(rows.movRows.map((r) => [r.sessionId, Number(r.total)]));

	return buildCommercialInsights({
		segment,
		todayIso,
		generatedAt: new Date().toISOString(),
		weather,
		orders: rows.sales.map(({ id, total, ...o }) => ({ ...o, total: Number(total), items: itemsByOrder.get(id) ?? [] })),
		expenses: rows.expRows.map((e) => ({ date: e.date, category: e.category, amount: Number(e.amount) })),
		closedSessions: rows.sessions.map((s) => ({
			channel: s.channel,
			cajaNumber: s.cajaNumber,
			openingCash: Number(s.openingCash),
			closingCash: Number(s.closingCash ?? 0),
			cashSales: cashBySession.get(s.id) ?? 0,
			debtCollected: debtBySession.get(s.id) ?? 0,
			withdrawn: movBySession.get(s.id) ?? 0,
		})),
		currentAvgCosts,
	});
}

const cache = new Map<Segment, { day: string; at: number; ttlMs: number; value: Promise<CommercialInsights> }>();

export function clearCommercialInsightsCache(): void {
	cache.clear();
}

export function getCommercialInsights(segment: Segment = 'minorista'): Promise<CommercialInsights> {
	const day = todayInArgentina();
	const hit = cache.get(segment);
	// A pending load is younger than the TTL, so concurrent callers share it.
	if (hit && hit.day === day && Date.now() - hit.at < hit.ttlMs) return hit.value;
	const value = load(segment, day);
	const entry = { day, at: Date.now(), ttlMs: CACHE_MS, value };
	cache.set(segment, entry);
	value.then(
		(res) => {
			if (res.weather.status === 'unavailable') entry.ttlMs = UNAVAILABLE_CACHE_MS;
		},
		() => {
			if (cache.get(segment)?.value === value) cache.delete(segment);
		},
	);
	return value;
}
