import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { BusinessError, catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad, Actions } from './$types';

import { productSchema, saveProductPrices, shouldUpdateCost } from '../product-form';

export const load: PageServerLoad = async () => {
	return { categories: await catalogService.getCategories() };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = productSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		const { price, wholesalePrice, costPrice, imageUrl, sku, ...productData } = parsed.data;
		try {
			const product = await catalogService.createProduct({
				...productData,
				sku: sku || undefined,
				imageUrl: imageUrl || undefined
			});
			await saveProductPrices(product.id, price, wholesalePrice);
			if (shouldUpdateCost(costPrice, 0)) {
				await inventoryService.setAvgCost(
					product.id,
					{ avgCost: costPrice!, reason: 'Costo inicial desde catálogo' },
					locals.user?.id
				);
			}
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError && err.code === 'DUPLICATE_SKU') {
				return fail(err.status, { errors: { sku: [err.message] }, values });
			}
			return fail(400, { values, error: userMessage(err, 'Error al crear el producto') });
		}

		redirect(303, '/catalogo/productos');
	}
};
