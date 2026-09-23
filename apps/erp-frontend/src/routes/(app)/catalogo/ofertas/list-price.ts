type Priced = { prices?: Array<{ price: string | number; priceTier?: { isDefault?: boolean } | null }> } | null | undefined;

/** Precio de lista de un producto: el de la lista por defecto, o el primero cargado. */
export function listPrice(product: Priced): number {
	const prices = product?.prices ?? [];
	return Number((prices.find((p) => p.priceTier?.isDefault) ?? prices[0])?.price ?? 0);
}
