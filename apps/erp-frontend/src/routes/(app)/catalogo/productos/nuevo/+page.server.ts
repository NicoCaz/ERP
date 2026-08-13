import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { catalogService } from '$lib/services/catalog.service';
import { api } from '$lib/services/api';
import type { PageServerLoad, Actions } from './$types';

import { productSchema } from './schema';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const categories = await catalogService.getCategories(options).catch(() => []);
	
	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof productSchema>, any>(zod(productSchema));

	return {
		form,
		categories
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof productSchema>, any>(request, zod(productSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		console.log("Create product form data received:", form.data);

		try {
			const { price, imageUrl, minStock, ...productData } = form.data;
			const product = await catalogService.createProduct({ ...productData, imageUrl: imageUrl || undefined, minStock }, options);

			if (price !== undefined && price >= 0) {
				let priceTiers = await catalogService.getPriceTiers(options).catch(() => []);
				let defaultTier = priceTiers.find(t => t.isDefault && t.isActive);
				if (!defaultTier) {
					defaultTier = priceTiers.find(t => t.isActive);
				}
				if (!defaultTier) {
					defaultTier = await api.post<any>('/price-tiers', { name: 'General', isDefault: true }, options);
				}
				
				if (defaultTier) {
					await catalogService.setProductPrice(product.id, {
						priceTierId: defaultTier.id,
						price
					}, options);
				}
			}
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al crear el producto'
			});
		}

		redirect(303, '/catalogo/productos');
	}
};
