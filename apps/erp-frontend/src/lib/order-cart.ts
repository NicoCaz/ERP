import { applyOffersToCart, type OfferLike } from './pos-offers.ts';
import { round2 } from './utils.ts';

type AgreedLine = { quantity: number; unitPrice: number };
export type OrderCartItem = {
	productId: string; name: string; quantity: number; unitPrice: number; noPromo?: boolean;
	/** Lines of the quote being confirmed: the client was told these prices. */
	agreed?: AgreedLine[];
};

/** Delivery surcharge over a price that may already `include` another one. */
export const surcharge = (pct: number, included = 0) => (price: number): number =>
	pct === included ? price : Math.round((price * (100 + pct) * 100) / (100 + included)) / 100;

/** One price for the product: the average when an offer split it into several lines. */
export function agreedPrice(lines: AgreedLine[]): number {
	const units = lines.reduce((sum, l) => sum + l.quantity, 0);
	return round2(lines.reduce((sum, l) => sum + l.quantity * l.unitPrice, 0) / units);
}

const agreedLines = (lines: AgreedLine[], quantity: number): AgreedLine[] =>
	lines.reduce((sum, l) => sum + l.quantity, 0) === quantity ? lines : [{ quantity, unitPrice: agreedPrice(lines) }];

/**
 * Prices a wholesale order with the same offer engine as the POS.
 * `lines` is what gets submitted (an offer may split a product into several lines);
 * `byProduct` is the per-row view: effective subtotal and offer names.
 * Items marked `noPromo` keep their typed price (e.g. clients who pay days later).
 * Items with `agreed` keep the price of their quote: no offers, and their own surcharge rule.
 */
export function priceOrderCart(
	cart: OrderCartItem[],
	offers: OfferLike[],
	paymentMethod: string,
	charged: (price: number) => number = (p) => p,
	chargedAgreed: (price: number) => number = charged
) {
	const { lines: offerLines, applied } = applyOffersToCart(
		cart.filter((i) => !i.noPromo && !i.agreed).map((i) => ({ product: { id: i.productId }, quantity: i.quantity, description: i.name, unitPrice: i.unitPrice })),
		offers,
		paymentMethod
	);
	const lines = [
		...offerLines.map((l) => ({ ...l, unitPrice: charged(l.unitPrice) })),
		...cart.filter((i) => i.noPromo && !i.agreed).map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: charged(i.unitPrice), offerName: undefined })),
		...cart.flatMap((i) => agreedLines(i.agreed ?? [], i.agreed ? i.quantity : 0).map((l) => ({ productId: i.productId, quantity: l.quantity, unitPrice: chargedAgreed(l.unitPrice), offerName: undefined })))
	];
	// The offer engine emits offer lines last; keep the order the operator loaded them in.
	const position = new Map(cart.map((i, idx) => [i.productId, idx]));
	const submit = lines
		.filter((l) => l.productId && l.quantity > 0)
		.sort((a, b) => (position.get(a.productId as string) ?? 0) - (position.get(b.productId as string) ?? 0))
		.map((l) => ({ productId: l.productId as string, quantity: l.quantity, unitPrice: l.unitPrice }));
	const byProduct = new Map<string, { subtotal: number; offers: string[] }>();
	for (const l of submit) {
		const row = byProduct.get(l.productId) ?? { subtotal: 0, offers: [] };
		row.subtotal = round2(row.subtotal + l.unitPrice * l.quantity);
		byProduct.set(l.productId, row);
	}
	for (const l of lines) {
		if (l.productId && l.offerName) byProduct.get(l.productId)?.offers.push(l.offerName);
	}
	const total = round2(submit.reduce((s, l) => s + l.unitPrice * l.quantity, 0));
	return { lines: submit, byProduct, applied, total };
}
