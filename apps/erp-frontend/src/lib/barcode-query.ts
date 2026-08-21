/** POS/caja: scanner EAN often lives in `sku` with `barcode` null. */

export function barcodeQueryVariants(query: string): string[] | null {
	const trimmed = query.trim();
	if (!/^\d[\d\s]*$/.test(trimmed)) return null;
	const digits = trimmed.replace(/\D/g, '');
	if (digits.length < 8 || digits.length > 14) return null;

	const variants = new Set<string>([digits]);
	if (digits.length === 14 && digits.startsWith('0')) variants.add(digits.slice(1));
	if (digits.length === 12) variants.add(`0${digits}`);
	if (digits.length === 13 && digits.startsWith('0')) variants.add(digits.slice(1));
	return [...variants];
}

export function isBarcodeQuery(query: string): boolean {
	return barcodeQueryVariants(query) !== null;
}
