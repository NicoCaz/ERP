/**
 * Stock deduction rules for sales. Pure, no imports: runs under `node --test`.
 *
 * Initial stock was never fully loaded, so a sale only deducts what is known to
 * exist: products without an Inventory row or with zero/negative stock are skipped,
 * and a sale never drives stock below zero.
 */

/** Units a sale may deduct: 0 when stock is unknown or not positive, else min(stock, requested). */
export function computeAvailableDeduction(currentStock: number | undefined, requestedQty: number): number {
	if (currentStock === undefined || currentStock <= 0 || requestedQty <= 0) return 0;
	return Math.min(currentStock, requestedQty);
}

/** Sums duplicated products and sorts by productId so concurrent sales lock rows in the same order. */
export function aggregateStockItems(
	items: Array<{ productId: string; quantity: number }>,
): Array<{ productId: string; quantity: number }> {
	const totals = new Map<string, number>();
	for (const item of items) totals.set(item.productId, (totals.get(item.productId) ?? 0) + item.quantity);
	return [...totals]
		.map(([productId, quantity]) => ({ productId, quantity }))
		.sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
}
