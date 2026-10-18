import { and, desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from './db';
import { priceChanged } from './price-changed';

export { priceChanged };

export async function listPriceSigns() {
	const rows = await db
		.select()
		.from(schema.priceSignAlerts)
		.orderBy(desc(schema.priceSignAlerts.createdAt))
		.limit(80);
	return {
		pending: rows.filter((r) => !r.acknowledgedAt),
		history: rows.filter((r) => r.acknowledgedAt)
	};
}

export async function countPendingPriceSigns() {
	return db.$count(schema.priceSignAlerts, isNull(schema.priceSignAlerts.acknowledgedAt));
}

export async function ackPriceSign(id: string, userId: string | undefined) {
	await db
		.update(schema.priceSignAlerts)
		.set({ acknowledgedAt: new Date(), acknowledgedBy: userId ?? null })
		.where(and(eq(schema.priceSignAlerts.id, id), isNull(schema.priceSignAlerts.acknowledgedAt)));
}
