import { z } from 'zod';
import { catalogService } from '$lib/server/catalog';

export const productSchema = z.object({
	// opcional: las lineas agrupadoras (ej. "SKYY SABORIZADOS") no tienen EAN propio
	sku: z.string().min(3, 'El SKU debe tener al menos 3 caracteres').optional().or(z.literal('')),
	name: z.string().min(3, 'El nombre debe tener al menos 3 caracteres'),
	categoryId: z
		.string({ required_error: 'Debe seleccionar una categoría válida' })
		.uuid('Debe seleccionar una categoría válida'),
	unitLabel: z.string().min(1, 'Definí la unidad (ej. unidad, caja, kg)').default('unidad'),
	// blank must fail, never coerce to $0
	price: z.preprocess(
		(v) => (v === '' ? undefined : v),
		z.coerce.number({ invalid_type_error: 'Ingresá el precio minorista' }).positive('El precio debe ser mayor a 0')
	),
	// vacío = no tocar el precio mayorista (sin el preprocess, '' se coerciona a 0)
	wholesalePrice: z.preprocess(
		(v) => (v === '' ? undefined : v),
		z.coerce.number().min(0, 'El precio no puede ser negativo').optional()
	),
	// vacío = no tocar el costo unitario (evita pisarlo con 0 al editar otros campos)
	costPrice: z.preprocess(
		(v) => (v === '' ? undefined : v),
		z.coerce.number().min(0, 'El costo no puede ser negativo').optional()
	),
	imageUrl: z.string().url('Debe ser una URL válida').optional().or(z.literal('')),
	minStock: z.coerce.number().min(0, 'El stock mínimo no puede ser negativo').default(0)
});

export function shouldUpdateCost(next: number | undefined, current: number): boolean {
	return next !== undefined && Math.abs(next - current) > 0.001;
}

/** Never undefined: ProductFields binds costPrice with a $bindable fallback (Svelte 5 throws props_invalid_value on undefined). */
export function costFieldValue(avgCost: string | number | null | undefined): number | '' {
	const n = Number(avgCost ?? 0);
	return n > 0 ? n : '';
}

/** Lista minorista (la default, o la primera activa) y mayorista (la primera activa no-default). */
export async function productTiers() {
	const tiers = await catalogService.getPriceTiers();
	return {
		retail: tiers.find((t) => t.isDefault && t.isActive) ?? tiers.find((t) => t.isActive),
		wholesale: tiers.find((t) => !t.isDefault && t.isActive)
	};
}

/** Precio minorista (crea la lista 'General' si no hay ninguna) y mayorista si hay lista mayorista. */
export async function saveProductPrices(productId: string, price: number, wholesalePrice: number | undefined) {
	const tiers = await productTiers();
	const retail = tiers.retail ?? (await catalogService.createPriceTier({ name: 'General', isDefault: true }));
	await catalogService.setProductPrice(productId, { priceTierId: retail.id, price });
	if (wholesalePrice !== undefined && tiers.wholesale) {
		await catalogService.setProductPrice(productId, { priceTierId: tiers.wholesale.id, price: wholesalePrice });
	}
}
