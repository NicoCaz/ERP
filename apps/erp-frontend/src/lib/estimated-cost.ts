/**
 * Cost estimate for products without a real purchase cost (avgCost 0 = unknown), from the sale
 * price: the wholesale price is about 11% over cost; retail-only products sell about 60% over cost.
 * SQL twin: `$lib/server/estimated-cost`.
 */
export const WHOLESALE_MARKUP = 1.11;
export const RETAIL_MARKUP = 1.6;

type TierPrice = {
	price: string | number;
	priceTier?: { name?: string | null; isDefault?: boolean | null } | null;
};

/** Estimated unit cost, or null when the product has no usable price. */
export function estimateCost(prices: TierPrice[] = []): number | null {
	const wholesale = Number(prices.find((p) => p.priceTier?.name === 'Mayorista')?.price ?? 0);
	if (wholesale > 0) return Math.round((wholesale / WHOLESALE_MARKUP) * 100) / 100;
	const retail = Number(prices.find((p) => p.priceTier?.isDefault)?.price ?? 0);
	if (retail > 0) return Math.round((retail / RETAIL_MARKUP) * 100) / 100;
	return null;
}
