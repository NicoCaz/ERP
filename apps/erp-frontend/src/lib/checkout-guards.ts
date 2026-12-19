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

/** Everything a checkout fixes about a sale, normalized to cents; both replay sides build one. */
export type SaleShape = {
	channel: string;
	cajaNumber?: number | null;
	clientId?: string | null;
	status?: string | null;
	owesInvoice: boolean;
	/**
	 * productId is "temp" for free-amount lines, which carry their description, and
	 * "variable:<sku>" for portions sold by amount. surchargeCents is the cashier's per-unit surcharge.
	 */
	items: Array<{
		productId: string;
		quantity: number;
		unitPriceCents: number | null;
		tempDescription?: string | null;
		surchargeCents?: number;
		surchargeReason?: string | null;
	}>;
	payments: Array<{ method: string; amountCents: number; surchargeCents: number }>;
};

/**
 * Canonical signature of a sale: item lines with the same product, price and description are
 * summed (offers split lines), then items and payments are sorted so order never matters.
 */
export function saleSignature(sale: SaleShape): string {
	const qty = new Map<string, number>();
	for (const i of sale.items) {
		const key = JSON.stringify([
			i.productId,
			i.unitPriceCents,
			i.tempDescription ?? null,
			i.surchargeCents ?? 0,
			i.surchargeCents ? (i.surchargeReason ?? null) : null,
		]);
		qty.set(key, (qty.get(key) ?? 0) + i.quantity);
	}
	const items = [...qty].map(([key, quantity]) => `${key}x${quantity}`).sort();
	const payments = sale.payments.map((p) => JSON.stringify([p.method, p.amountCents, p.surchargeCents])).sort();
	return JSON.stringify([
		sale.channel,
		sale.cajaNumber ?? null,
		sale.clientId ?? null,
		sale.status ?? null,
		sale.owesInvoice,
		items,
		payments,
	]);
}

export function sameSale(a: SaleShape, b: SaleShape): boolean {
	return saleSignature(a) === saleSignature(b);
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
