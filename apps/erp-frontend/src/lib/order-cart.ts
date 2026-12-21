import { applyOffersToCart, type OfferLike } from './pos-offers.ts';
import { round2 } from './utils.ts';

export type OrderCartItem = { productId: string; name: string; quantity: number; unitPrice: number; noPromo?: boolean };

/**
 * Prices a wholesale order with the same offer engine as the POS.
 * `lines` is what gets submitted (an offer may split a product into several lines);
 * `byProduct` is the per-row view: effective subtotal and offer names.
 * Items marked `noPromo` keep their typed price (e.g. clients who pay days later).
 */
export function priceOrderCart(
	cart: OrderCartItem[],
	offers: OfferLike[],
	paymentMethod: string,
	charged: (price: number) => number = (p) => p
) {
	const { lines: offerLines, applied } = applyOffersToCart(
		cart.filter((i) => !i.noPromo).map((i) => ({ product: { id: i.productId }, quantity: i.quantity, description: i.name, unitPrice: i.unitPrice })),
		offers,
		paymentMethod
	);
	const lines = [
		...offerLines,
		...cart.filter((i) => i.noPromo).map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: i.unitPrice, offerName: undefined }))
	];
	// The offer engine emits offer lines last; keep the order the operator loaded them in.
	const position = new Map(cart.map((i, idx) => [i.productId, idx]));
	const submit = lines
		.filter((l) => l.productId && l.quantity > 0)
		.sort((a, b) => (position.get(a.productId as string) ?? 0) - (position.get(b.productId as string) ?? 0))
		.map((l) => ({ productId: l.productId as string, quantity: l.quantity, unitPrice: charged(l.unitPrice) }));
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
