import { and, desc, eq, isNotNull, isNull } from 'drizzle-orm';
import { db, schema } from './db';
import { priceChanged } from './price-changed';

export { priceChanged };

export async function listPriceSigns() {
	// Separate queries: a shared limit let recent acknowledged signs push old pending ones out.
	const { priceSignAlerts: t } = schema;
	const [pending, history] = await Promise.all([
		db.select().from(t).where(isNull(t.acknowledgedAt)).orderBy(desc(t.createdAt)).limit(200),
		db.select().from(t).where(isNotNull(t.acknowledgedAt)).orderBy(desc(t.createdAt)).limit(50)
	]);
	return { pending, history };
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
