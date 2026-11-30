export type CashStatus = { kind: 'empty' | 'short' | 'exact' | 'change'; amount: number };

/** Cash payment state: what the customer handed over vs. the total, rounded to cents. */
export function cashStatus(received: string, total: number): CashStatus {
	const paid = Number.parseFloat(received);
	if (received.trim() === '' || Number.isNaN(paid)) return { kind: 'empty', amount: 0 };
	const diff = Math.round((paid - total) * 100) / 100;
	if (diff === 0) return { kind: 'exact', amount: 0 };
	return diff > 0 ? { kind: 'change', amount: diff } : { kind: 'short', amount: -diff };
}
