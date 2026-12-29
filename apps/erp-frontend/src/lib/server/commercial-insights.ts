// Read-only loader for /reportes/inteligencia: DB + weather in, pure model out.
import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { SOLD_STATUSES } from './reports';
import { getWeather } from './weather';
import { argentineDayRangeUtc, todayInArgentina } from '$lib/pos-invoicing';
import { buildCommercialInsights, type CommercialInsights, type ModelItem, type Segment } from '$lib/commercial-model';

const CACHE_MS = 30 * 60 * 1000;
const UNAVAILABLE_CACHE_MS = 5 * 60 * 1000;
const HISTORY_DAYS = 92;
// ponytail: newest 50k retail baskets; aggregate combos in SQL if the history outgrows this.
const MAX_BASKETS = 50_000;

const { orders, orderItems, products, categories, priceTiers, offers, offerItems } = schema;
// Naive UTC timestamp -> Argentine wall clock.
const art = sql`(${orders.createdAt} AT TIME ZONE 'UTC') AT TIME ZONE 'America/Argentina/Buenos_Aires'`;
const artDate = sql<string>`to_char(${art}, 'YYYY-MM-DD')`;

async function load(segment: Segment, todayIso: string): Promise<CommercialInsights> {
	// Outside the transaction: never hold a pool connection while waiting on the network.
	const weather = await getWeather();
	const since = argentineDayRangeUtc(todayIso).from;
	since.setUTCDate(since.getUTCDate() - HISTORY_DAYS);

	// One connection, one query at a time: the 10-connection pool belongs to the POS.
	const rows = await db.transaction(async (tx) => {
		await tx.execute(sql`SET LOCAL TRANSACTION READ ONLY`);
		await tx.execute(sql`SET LOCAL statement_timeout = '5000'`);

		const recent = and(
			inArray(orders.status, [...SOLD_STATUSES]),
			gte(orders.createdAt, since),
			lt(orders.createdAt, argentineDayRangeUtc(todayIso).to),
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
				name: products.name,
				categoryName: categories.name,
			})
			.from(orderItems)
			.innerJoin(orders, eq(orderItems.orderId, orders.id))
			.innerJoin(products, eq(orderItems.productId, products.id))
			.innerJoin(categories, eq(products.categoryId, categories.id))
			.where(recent);
		// All history: combos do not suffer from the POS ramp-up bias.
		const baskets = await tx
			.select({
				date: artDate,
				total: orders.total,
				productIds: sql<string[]>`json_agg(distinct ${orderItems.productId})`,
			})
			.from(orders)
			.innerJoin(priceTiers, eq(orders.priceTierId, priceTiers.id))
			.innerJoin(orderItems, eq(orderItems.orderId, orders.id))
			.innerJoin(products, eq(orderItems.productId, products.id))
			.innerJoin(categories, eq(products.categoryId, categories.id))
			.where(
				and(
					inArray(orders.status, [...SOLD_STATUSES]),
					eq(priceTiers.isDefault, true),
					sql`${orders.total} > 10`,
					sql`${categories.name} <> 'Sistema'`,
				),
			)
			.groupBy(orders.id)
			.having(sql`count(distinct ${orderItems.productId}) between 2 and 10`)
			.orderBy(sql`${orders.createdAt} desc`)
			.limit(MAX_BASKETS);
		const catalog = await tx
			.select({ id: products.id, name: products.name, categoryName: categories.name, isActive: products.isActive })
			.from(products)
			.innerJoin(categories, eq(products.categoryId, categories.id));
		const comboItems = await tx
			.select({ offerId: offerItems.offerId, productId: offerItems.productId })
			.from(offerItems)
			.innerJoin(offers, eq(offerItems.offerId, offers.id))
			.where(and(eq(offers.type, 'COMBO'), eq(offers.isActive, true)));

		return { sales, items, baskets, catalog, comboItems };
	});

	const itemsByOrder = new Map<string, ModelItem[]>();
	for (const { orderId, ...item } of rows.items) {
		const list = itemsByOrder.get(orderId);
		if (list) list.push(item);
		else itemsByOrder.set(orderId, [item]);
	}
	const comboOffers = new Map<string, string[]>();
	for (const { offerId, productId } of rows.comboItems) {
		comboOffers.set(offerId, [...(comboOffers.get(offerId) ?? []), productId]);
	}

	return buildCommercialInsights({
		segment,
		todayIso,
		generatedAt: new Date().toISOString(),
		weather,
		orders: rows.sales.map(({ id, total, ...o }) => ({ ...o, total: Number(total), items: itemsByOrder.get(id) ?? [] })),
		baskets: rows.baskets.map((b) => ({ ...b, total: Number(b.total) })),
		products: rows.catalog,
		comboOffers: [...comboOffers.values()].map((productIds) => ({ productIds })),
	});
}

const cache = new Map<Segment, { day: string; at: number; ttlMs: number; value: Promise<CommercialInsights> }>();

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
