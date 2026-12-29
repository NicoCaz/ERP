/** Rules of the purchase form. Pure, runs under `node --test`. */
const round2 = (n: number) => Math.round(n * 100) / 100;

type Typed = number | string | null | undefined;
/** What the invoice says: `quantity` packs with `pack` units each, at `price` per pack. */
export type PackLine = { quantity: Typed; pack: Typed; price: Typed };
export type PurchaseLine = PackLine & { productId: string; rawName?: string };

export const emptyLine = (): PurchaseLine => ({ productId: '', quantity: '', pack: '', price: '' });

const numberOf = (v: Typed) => (v === '' || v === null || v === undefined ? NaN : Number(v));

/** Units and cost per unit of a row; null while something is missing or wrong. Empty `pack` = single units. */
export function toUnits(line: PackLine): { units: number; unitCost: number } | null {
	const quantity = numberOf(line.quantity);
	const pack = line.pack === '' || line.pack == null ? 1 : Number(line.pack);
	const price = numberOf(line.price);
	if (!Number.isInteger(quantity) || quantity <= 0 || !Number.isInteger(pack) || pack <= 0 || !(price >= 0)) return null;
	return { units: quantity * pack, unitCost: round2(price / pack) };
}

export type PurchaseAlert = { kind: 'loss'; salePrice: number } | { kind: 'up'; percent: number } | { kind: 'low' };

/** Warning for a unit cost against the last purchase and the current sale prices; null = nothing odd. */
export function purchaseAlert(unitCost: number, lastCost: number | null, salePrices: number[]): PurchaseAlert | null {
	if (!(unitCost > 0)) return null;
	const prices = salePrices.filter((p) => p > 0);
	const salePrice = prices.length ? Math.min(...prices) : null;
	if (salePrice !== null && unitCost >= salePrice) return { kind: 'loss', salePrice };
	if (lastCost ? unitCost < lastCost * 0.7 : salePrice !== null && unitCost < salePrice * 0.3) return { kind: 'low' };
	if (lastCost && unitCost > lastCost * 1.01) return { kind: 'up', percent: Math.round((unitCost / lastCost - 1) * 100) };
	return null;
}

export const lineTotal = (line: PackLine) => round2((numberOf(line.quantity) || 0) * (numberOf(line.price) || 0));

/** Scales the prices so the rows add up to the invoice total: spreads VAT, taxes or a general discount. */
export function spreadTotal<T extends PackLine>(lines: T[], total: number): T[] {
	const sum = lines.reduce((acc, l) => acc + lineTotal(l), 0);
	if (!(sum > 0) || !(total > 0)) return lines;
	return lines.map((l) => (lineTotal(l) > 0 ? { ...l, price: round2((Number(l.price) * total) / sum) } : l));
}

type Units = { productId: string; quantity: number };

/** Same products with the same units: most likely the same delivery loaded twice. */
export function isSamePurchase(a: Units[], b: Units[]): boolean {
	const key = (rows: Units[]) => {
		const sums = new Map<string, number>();
		for (const r of rows) sums.set(r.productId, (sums.get(r.productId) ?? 0) + r.quantity);
		return JSON.stringify([...sums].sort());
	};
	return key(a) === key(b);
}

// The draft survives leaving the page, and lets other screens open a purchase already filled in.
export const PURCHASE_DRAFT_KEY = 'erp:purchase-draft';

/** Saves a purchase to review in the form. False when the person keeps the one already in progress. */
export function startPurchase(items: PurchaseLine[], reference = ''): boolean {
	if (localStorage.getItem(PURCHASE_DRAFT_KEY) && !confirm('Tenés una compra a medio cargar. ¿Querés reemplazarla por esta?')) return false;
	localStorage.setItem(PURCHASE_DRAFT_KEY, JSON.stringify({ reference, items }));
	return true;
}
