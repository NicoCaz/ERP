import { reportHandledError } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { BusinessError, catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

import { productSchema, saveProductPrices } from '../product-form';

export const load: PageServerLoad = async () => {
	return { categories: await catalogService.getCategories() };
};

export const actions: Actions = {
	default: async ({ request }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = productSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		const { price, wholesalePrice, imageUrl, sku, ...productData } = parsed.data;
		try {
			const product = await catalogService.createProduct({
				...productData,
				sku: sku || undefined,
				imageUrl: imageUrl || undefined
			});
			await saveProductPrices(product.id, price, wholesalePrice);
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError && err.code === 'DUPLICATE_SKU') {
				return fail(err.status, { errors: { sku: [err.message] }, values });
			}
			return fail(400, { values, error: err instanceof Error ? err.message : 'Error al crear el producto' });
		}

		redirect(303, '/catalogo/productos');
	}
};
