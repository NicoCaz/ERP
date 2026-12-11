// Shared rules for the offer create/edit forms (client and server).

/** Auto-generated name of a "buy X pay Y" promo. */
export function promoAutoName(buyQty: number, payQty: number, productName: string): string {
	return `${buyQty}x${payQty} ${productName}`;
}

/** Scale prices and FIXED combo totals must be above $0. */
export function isPositivePrice(price: number): boolean {
	return Number.isFinite(price) && price > 0;
}

/** keydown handler: Enter runs `action` instead of submitting the surrounding form. */
export function onEnter(action: () => void) {
	return (e: KeyboardEvent) => {
		if (e.key !== 'Enter') return;
		e.preventDefault();
		action();
	};
}
