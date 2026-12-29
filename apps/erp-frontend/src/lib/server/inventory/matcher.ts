/** Links a product name read from an invoice photo with the catalogue. Pure, runs under `node --test`. */
import { productSearchText, searchByText, searchTokens } from '../../product-search.ts';

export interface MatchCandidate {
	id: string;
	name: string;
	sku?: string | null;
	barcode?: string | null;
}

const fold = (s: string) => s.toLowerCase().trim();
const isNumber = (t: string) => /^\d+$/.test(t);

/** Drops what is about the box, not the product: "6X750ML" -> "750ML", "X 6", "CAJA", "LATA". */
const withoutPackaging = (raw: string) =>
	raw
		.replace(/(?<![\d.,])\d{1,2}\s*x\s*(?=\d)/gi, ' ')
		.replace(/\bx\s*\d{1,2}\b(?![.,]\d)/gi, ' ')
		.replace(/\b(?:cajas?|packs?|bultos?|latas?|botellas?|bot|unid(?:ades)?|un)\b/gi, ' ');

/**
 * Product id, or null to let the person choose. A wrong match loads a wrong cost, so it needs
 * most of the words and, when the invoice names a size, that same size.
 */
export function matchProduct(rawName: string, candidates: MatchCandidate[]): string | null {
	const raw = fold(rawName);
	if (!raw) return null;
	const exact = candidates.find((c) => [c.name, c.sku, c.barcode].some((code) => code && fold(code) === raw));
	if (exact) return exact.id;

	const text = withoutPackaging(rawName);
	const tokens = searchTokens(text);
	const words = tokens.filter((t) => !isNumber(t));
	const sizes = tokens.filter(isNumber);
	if (words.length === 0) return null;

	const matches = searchByText(candidates, text, productSearchText).matches.filter((c) => {
		const missing = searchByText([c], text, productSearchText).unknown.filter((t) => !isNumber(t));
		return missing.length * 2 < words.length;
	});
	const sizesOf = (c: MatchCandidate) => searchTokens(c.name).filter(isNumber);
	const sameSize = matches.find((c) => sizesOf(c).some((s) => sizes.includes(s)));
	if (sameSize) return sameSize.id;
	// Brands without sizes in their names can still match; "BRANCA MINI" must not stand in for a missing size.
	if (sizes.length && matches.some((c) => sizesOf(c).length)) return null;
	return matches[0]?.id ?? null;
}
