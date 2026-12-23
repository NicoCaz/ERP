import { reportHandledError } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { BusinessError, catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
import { hasExactCents } from '$lib/checkout-guards';
import { validateReceiptImage } from '$lib/ai-guards';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	// Selector de producto: necesita el catalogo completo, no la primera pagina.
	const [{ data }, categories, lastPurchases, suppliers] = await Promise.all([
		catalogService.getProducts({ limit: 10_000 }),
		catalogService.getCategories(),
		inventoryService.getLastPurchases(),
		inventoryService.getSuppliers()
	]);
	const last = new Map(lastPurchases.map((p) => [p.productId, p]));
	const products = data.map((p) => {
		const price = (find: (t: { name: string; isDefault: boolean }) => boolean) =>
			Number(p.prices.find((x) => find(x.priceTier))?.price ?? 0);
		const purchase = last.get(p.id);
		return {
			id: p.id,
			name: p.name,
			sku: p.sku,
			barcode: p.barcode,
			retail: price((t) => t.isDefault),
			wholesale: price((t) => t.name === 'Mayorista'),
			last: purchase
				? { cost: Number(purchase.unitCost ?? 0), supplier: purchase.supplier, date: purchase.createdAt }
				: null
		};
	});
	return { products, categories: categories.map(({ id, name }) => ({ id, name })), suppliers };
};

const itemsSchema = z
	.array(
		z.object({
			productId: z.string().uuid('Elegí el producto en todas las filas.'),
			quantity: z.number().int().positive('La cantidad debe ser un número entero mayor a cero.').max(1_000_000, 'Revisá las cantidades: hay una demasiado grande.'),
			unitCost: z.number().min(0, 'El precio no puede ser negativo.').refine(hasExactCents, 'El costo admite hasta 2 decimales.')
		})
	)
	.min(1, 'Agregá al menos un producto.');

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const reference = data.get('reference')?.toString().trim() || undefined;
		const image = data.get('receiptImage')?.toString();

		let raw: unknown;
		try {
			raw = JSON.parse(String(data.get('items') ?? ''));
		} catch {
			return fail(400, { error: 'No se pudieron leer los productos. Probá de nuevo.' });
		}
		const items = itemsSchema.safeParse(raw);
		if (!items.success) return fail(400, { error: items.error.issues[0].message });
		if (image && !validateReceiptImage(image, 'image/jpeg').ok) return fail(400, { error: 'La foto no es válida. Sacala de nuevo.' });

		if (data.get('repeat') !== 'yes') {
			const same = await inventoryService.findRepeatedPurchase(items.data);
			if (same)
				return fail(409, {
					repeated: { at: same.createdAt, reference: same.reference ?? '' }
				});
		}

		try {
			await inventoryService.purchaseStock({ reference, items: items.data, receiptImageBase64: image || undefined, submitKey: data.get('submitKey') }, locals.user?.id);
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError) return fail(err.status, { error: err.message });
			return fail(500, { error: 'No se pudo guardar la compra. No se cargó nada: probá de nuevo.' });
		}

		redirect(303, '/inventario/compras?guardada=1');
	}
};
