import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { BusinessError, catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad, Actions } from './$types';

import { productSchema, productTiers, saveProductPrices, shouldUpdateCost } from '../product-form';

const stockSchema = z.object({
	quantity: z.coerce.number().int('Debe ser un número entero'),
	// Stock the user saw when editing; a concurrent change makes the adjustment fail instead of overwriting it.
	expectedStock: z.preprocess((v) => (v === '' || v == null ? undefined : v), z.coerce.number().int().optional()),
	reference: z.string().min(5, 'Indicá un motivo (min. 5 caracteres)').max(500, 'Demasiado largo')
});

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;
	const product = await catalogService.getProductById(id).catch((err) => {
		reportHandledError(err);
		redirect(303, '/catalogo/productos');
	});
	const [categories, tiers, inv] = await Promise.all([
		catalogService.getCategories(),
		productTiers(),
		inventoryService.getByProductId(id)
	]);

	const retail = product.prices.find((p) => p.priceTierId === tiers.retail?.id);
	const wholesale = product.prices.find((p) => p.priceTierId === tiers.wholesale?.id);
	const currentCost = Number(inv?.avgCost ?? 0);

	return {
		product,
		categories,
		currentStock: inv?.quantity ?? 0,
		values: {
			sku: product.sku,
			name: product.name,
			categoryId: product.categoryId,
			unitLabel: product.unitLabel,
			price: retail ? Number(retail.price) : 0,
			wholesalePrice: wholesale ? Number(wholesale.price) : undefined,
			costPrice: currentCost > 0 ? currentCost : undefined,
			imageUrl: product.imageUrl ?? '',
			minStock: product.minStock ?? 0
		},
		updatedAt: { retail: retail?.updatedAt ?? null, wholesale: wholesale?.updatedAt ?? null }
	};
};

export const actions: Actions = {
	save: async ({ params, request, locals }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = productSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		const { price, wholesalePrice, costPrice, imageUrl, ...productData } = parsed.data;
		try {
			await catalogService.updateProduct(params.id, { ...productData, imageUrl: imageUrl || undefined });
			await saveProductPrices(params.id, price, wholesalePrice);
			const currentCost = Number((await inventoryService.getByProductId(params.id))?.avgCost ?? 0);
			if (shouldUpdateCost(costPrice, currentCost)) {
				await inventoryService.setAvgCost(
					params.id,
					{ avgCost: costPrice!, reason: 'Actualización de costo desde catálogo' },
					locals.user?.id
				);
			}
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError && err.code === 'DUPLICATE_SKU') {
				return fail(err.status, { errors: { sku: [err.message] }, values });
			}
			return fail(400, { values, error: userMessage(err, 'Error al actualizar el producto') });
		}

		redirect(303, '/catalogo/productos');
	},

	toggleActive: async ({ params }) => {
		const { id } = params;

		const product = await catalogService.getProductById(id);
		await catalogService.updateProduct(id, { isActive: !product.isActive });

		redirect(303, `/catalogo/productos/${id}`);
	},

	adjustStock: async ({ params, request, locals }) => {
		const { id } = params;
		const product = await catalogService.getProductById(id);

		const stockValues = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = stockSchema.safeParse(stockValues);
		if (!parsed.success) return fail(400, { stockErrors: parsed.error.flatten().fieldErrors, stockValues });

		if (!product.isStockManaged) {
			return fail(400, { stockValues, stockError: 'Este producto no maneja stock.' });
		}

		try {
			await inventoryService.adjustStock(
				{
					productId: id,
					targetQuantity: parsed.data.quantity,
					expectedStock: parsed.data.expectedStock,
					reference: parsed.data.reference.trim()
				},
				locals.user?.id
			);
		} catch (err) {
			if (err instanceof BusinessError) {
				if (err.code === 'STOCK_CONFLICT') {
					const currentStock = await inventoryService.getStock(id);
					return fail(err.status, { stockValues, stockError: err.message, currentStock });
				}
				return fail(err.status, { stockValues, stockError: err.message });
			}
			throw err;
		}

		redirect(303, `/catalogo/productos/${id}`);
	}
};
