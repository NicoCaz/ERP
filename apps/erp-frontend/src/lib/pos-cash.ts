export type CashStatus = { kind: 'empty' | 'short' | 'exact' | 'change'; amount: number };

/** Cash payment state: what the customer handed over vs. the total, rounded to cents. */
export function cashStatus(received: string, total: number): CashStatus {
	const paid = Number.parseFloat(received);
	if (received.trim() === '' || Number.isNaN(paid)) return { kind: 'empty', amount: 0 };
	const diff = Math.round((paid - total) * 100) / 100;
	if (diff === 0) return { kind: 'exact', amount: 0 };
	return diff > 0 ? { kind: 'change', amount: diff } : { kind: 'short', amount: -diff };
}

/** Optional card surcharge on the card-paid portion, rounded to cents. */
export function computeCardSurcharge(
	cardAmount: number,
	surchargePercent: number,
	apply: boolean
): number {
	if (!apply || !(cardAmount > 0) || !(surchargePercent > 0)) return 0;
	return Math.round(cardAmount * surchargePercent) / 100;
}

export function parseOptionalSurchargePercent(
	apply: boolean,
	raw: string
): { valid: boolean; percent: number } {
	if (!apply) return { valid: true, percent: 0 };
	const trimmed = String(raw ?? '').trim();
	if (trimmed === '') return { valid: false, percent: 0 };
	const n = Number(trimmed);
	if (!Number.isFinite(n) || n < 0 || n > 100) return { valid: false, percent: 0 };
	return { valid: true, percent: Math.round(n * 100) / 100 };
}
