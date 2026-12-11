export const RESTOCK_WINDOW_DAYS = 30;

/**
 * @param {number} sold
 * @param {number} stock
 */
export function restockEstimate(sold, stock) {
	const available = Math.max(0, stock);

	return {
		coverageDays: sold > 0 ? (available * RESTOCK_WINDOW_DAYS) / sold : null,
		suggested: Math.max(0, sold - available)
	};
}
