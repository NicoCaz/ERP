import type { PosPayment, PosProduct, PosSaleItem } from './services/pos.service';
import { toCents } from './checkout-guards.ts';
import { isValidCashAmount } from './cash-session-guards.ts';
import { applyOffersToCart, type OfferLike } from './pos-offers.ts';

export type CartItem = Omit<PosSaleItem, 'productId'> & {
	product: PosProduct | null;
	description: string;
	unitPrice: number;
	/** The increase came from the +10% button, not from a manual edit. */
	tenPercent?: boolean;
};

export const portions = { 'QUESO-SUELTO': 'Queso', 'SALAME-SUELTO': 'Salame', ENVASE: 'Envase' } as const;

export function saleItem({ product, variableSku, unitPrice, tenPercent: _tenPercent, ...line }: CartItem): PosSaleItem {
	if (variableSku) return { variableSku, quantity: 1, unitPrice };
	return { productId: product?.id, unitPrice, ...line };
}

export function unitIncrease(base: number, price: number) {
	if (!isValidCashAmount(price, true)) return 0;
	return Math.max(0, toCents(price) - toCents(base)) / 100;
}

/** Sets a line's catalog price; a +10% line gets its increase recalculated from the new price. */
export function setLinePrice(item: CartItem, unitPrice: number, tenPercent = !!item.tenPercent) {
	item.unitPrice = unitPrice;
	if (!tenPercent && !item.tenPercent) return; // a manual increase stays as the cashier set it
	const increase = tenPercent ? Math.round(toCents(unitPrice) / 10) / 100 : 0;
	item.tenPercent = increase > 0;
	item.unitSurcharge = increase || undefined;
	item.surchargeReason = increase ? 'Aumento 10%' : undefined;
}

export function checkoutPayments(total: number, payments: PosPayment[], clientId?: string) {
	if (!payments.every((p) => isValidCashAmount(p.amount))) return null;
	if (payments.reduce((sum, p) => sum + toCents(p.amount), 0) !== toCents(total)) return null;
	const active = payments.filter((p) => p.amount > 0);
	const credit = active.find((p) => p.method === 'ACCOUNT')?.amount;
	if (!active.length || (credit && !clientId)) return null;
	return { payments: active, clientId: credit ? clientId : undefined };
}

// The other field may still be empty when the first input event fires.
export function splitRemainder(items: CartItem[], offers: OfferLike[], amount: number, method: string, other: string) {
	const { total } = priceCart(items, offers, amount > 0 ? [method, other] : other);
	return Math.max(0, toCents(total) - toCents(amount)) / 100;
}

// Offers can split a catalog line. Apply the increase once per original unit.
export function priceCart(items: CartItem[], offers: OfferLike[], methods: string | string[]) {
	const priced = applyOffersToCart(items, offers, methods);
	const baseByProduct = new Map<string, number>();
	for (const { productId, quantity, unitPrice } of priced.lines) {
		if (productId) baseByProduct.set(productId, (baseByProduct.get(productId) ?? 0) + toCents(unitPrice) * quantity);
	}
	let increase = 0;
	const rows = items.map(({ product, quantity, unitPrice, unitSurcharge }) => {
		const base = product ? baseByProduct.get(product.id)! : toCents(unitPrice) * quantity;
		const extra = toCents(unitSurcharge ?? 0) * quantity;
		increase += extra;
		return { base: base / 100, unit: Math.round(base / quantity) / 100, total: (base + extra) / 100 };
	});
	return { rows, applied: priced.applied, increase: increase / 100, total: (toCents(priced.total) + increase) / 100 };
}
