/**
 * Checkout guards shared by the registers and the server. Pure, no imports: runs under `node --test`.
 */

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function isUuid(value: string): boolean {
	return UUID_RE.test(value);
}

/** Finite amount with no fraction of a cent (1.005 is rejected, 1.05 is fine). */
export function hasExactCents(value: number): boolean {
	return Number.isFinite(value) && Math.abs(Math.round(value * 100) / 100 - value) <= 1e-6;
}

export function toCents(value: number): number {
	return Math.round(value * 100);
}

/** Order-independent "productId:qty" signature; duplicated products are summed. */
export function itemsFingerprint(items: Array<{ productId: string; quantity: number }>): string {
	const totals = new Map<string, number>();
	for (const i of items) totals.set(i.productId, (totals.get(i.productId) ?? 0) + i.quantity);
	return [...totals]
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([id, qty]) => `${id}:${qty}`)
		.join('|');
}

export type RequestKey = { signature: string; id: string };

/**
 * Idempotency key bound to the exact checkout payload: the same payload (a retry) keeps its
 * UUID, any change (cart, client, payments, surcharge, invoice) gets a new one.
 */
export function requestKeyFor(previous: RequestKey | null, payload: unknown, newId: () => string = () => crypto.randomUUID()): RequestKey {
	const signature = JSON.stringify(payload);
	return previous?.signature === signature ? previous : { signature, id: newId() };
}
