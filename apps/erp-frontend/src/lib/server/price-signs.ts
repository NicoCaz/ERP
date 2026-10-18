import { and, desc, eq, isNull } from 'drizzle-orm';
import { db, schema } from './db';

/** Prev price missing (alta) → no alerta. Solo cambio de valor. */
export function priceChanged(prev: string | number | null | undefined, next: string | number) {
	if (prev == null || prev === '') return false;
	return Number(prev).toFixed(2) !== Number(next).toFixed(2);
}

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
