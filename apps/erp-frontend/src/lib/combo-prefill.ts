// Pure parser for /catalogo/ofertas/nueva?combo=<id>:<qty>,<id>:<qty>&nombre=<name>. No $lib imports: node --test runs it directly.
export type ComboPrefill = {
	mode: 'COMBO';
	name: string;
	items: { productId: string; quantity: number }[];
	/** Requested products that were dropped: unknown, inactive, invalid quantity or over the cap. */
	missingCount: number;
};

export const MAX_COMBO_ITEMS = 10;
export const MAX_COMBO_QUANTITY = 99;
const MAX_NAME_LENGTH = 120;

/** Only product ids and quantities come from the URL: price and discount are always decided by the user. */
export function parseComboPrefill(
	params: URLSearchParams,
	activeProducts: readonly { id: string }[]
): ComboPrefill | null {
	const entries = (params.get('combo') ?? '')
		.split(',')
		.map((entry) => entry.trim())
		.filter(Boolean);
	if (entries.length === 0) return null;

	const activeIds = new Set(activeProducts.map((p) => p.id));
	const quantities = new Map<string, number>();
	const dropped = new Set<string>();

	for (const entry of entries) {
		const [id, rawQuantity = '', ...rest] = entry.split(':');
		const quantity = /^\d+$/.test(rawQuantity) ? Number(rawQuantity) : 0;
		const valid = rest.length === 0 && activeIds.has(id) && quantity >= 1 && quantity <= MAX_COMBO_QUANTITY;
		if (!valid || (!quantities.has(id) && quantities.size >= MAX_COMBO_ITEMS)) {
			dropped.add(id);
			continue;
		}
		quantities.set(id, Math.min(MAX_COMBO_QUANTITY, (quantities.get(id) ?? 0) + quantity));
	}

	return {
		mode: 'COMBO',
		name: (params.get('nombre') ?? '').trim().slice(0, MAX_NAME_LENGTH),
		items: [...quantities].map(([productId, quantity]) => ({ productId, quantity })),
		missingCount: [...dropped].filter((id) => !quantities.has(id)).length
	};
}
