import { fail, redirect } from '@sveltejs/kit';
import { setError, superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { BusinessError, catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

import { productSchema } from './schema';

export const load: PageServerLoad = async () => {
	const categories = await catalogService.getCategories().catch(() => []);

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof productSchema>, any>(zod(productSchema));

	return {
		form,
		categories
	};
};

export const actions: Actions = {
	default: async ({ request }) => {
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof productSchema>, any>(request, zod(productSchema));

		if (!form.valid) {
			return fail(400, { form, error: '' });
		}

		try {
			const { price, wholesalePrice, imageUrl, minStock, sku, ...productData } = form.data;
			const product = await catalogService.createProduct({
				...productData,
				sku: sku || undefined,
				imageUrl: imageUrl || undefined,
				minStock
			});

			if (price !== undefined && price >= 0) {
				let priceTiers = await catalogService.getPriceTiers().catch(() => []);
				let defaultTier = priceTiers.find((t) => t.isDefault && t.isActive);
				if (!defaultTier) {
					defaultTier = priceTiers.find((t) => t.isActive);
				}
				if (!defaultTier) {
					defaultTier = await catalogService.createPriceTier({ name: 'General', isDefault: true });
				}

				if (defaultTier) {
					await catalogService.setProductPrice(product.id, {
						priceTierId: defaultTier.id,
						price
					});
				}

				if (wholesalePrice !== undefined && wholesalePrice >= 0) {
					const priceTiers2 = await catalogService.getPriceTiers().catch(() => []);
					const wholesaleTier = priceTiers2.find((t) => !t.isDefault && t.isActive);
					if (wholesaleTier) {
						await catalogService.setProductPrice(product.id, {
							priceTierId: wholesaleTier.id,
							price: wholesalePrice
						});
					}
				}
			}
		} catch (err: unknown) {
			if (err instanceof BusinessError && err.code === 'DUPLICATE_SKU') {
				setError(form, 'sku', err.message);
				return fail(err.status, { form });
			}
			const message = err instanceof Error ? err.message : 'Error al crear el producto';
			return fail(400, { form, error: message });
		}

		redirect(303, '/catalogo/productos');
	}
};
