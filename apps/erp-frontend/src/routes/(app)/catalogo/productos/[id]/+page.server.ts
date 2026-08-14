import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { catalogService } from '$lib/services/catalog.service';
import { api } from '$lib/services/api';
import type { PageServerLoad, Actions } from './$types';

import { productSchema } from '../nuevo/schema';

export const load: PageServerLoad = async ({ params, cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };
	const { id } = params;

	try {
		const product = await catalogService.getProductById(id, options);
		const categories = await catalogService.getCategories(options).catch(() => []);
		const priceTiers = await catalogService.getPriceTiers(options).catch(() => []);

		let defaultTier = priceTiers.find(t => t.isDefault && t.isActive);
		if (!defaultTier) {
			defaultTier = priceTiers.find(t => t.isActive);
		}

		// Find current price for the default tier
		const defaultPriceItem = product.prices?.find(p => p.priceTierId === defaultTier?.id);
		const price = defaultPriceItem ? Number(defaultPriceItem.price) : 0;

		const productData = {
			sku: product.sku,
			name: product.name,
			categoryId: product.categoryId,
			unitLabel: product.unitLabel,
			price,
			imageUrl: product.imageUrl ?? '',
			minStock: product.minStock ?? 0,
		};

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(productData, zod(productSchema));

		return {
			product,
			categories,
			form
		};
	} catch (e) {
		console.error("Error loading product details:", e);
		redirect(303, '/catalogo/productos');
	}
};

export const actions: Actions = {
	save: async ({ params, request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(request, zod(productSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		console.log("Form data received:", form.data);

		try {
			const data = form.data as any;
			const { price, imageUrl, minStock, ...productData } = data;
			await catalogService.updateProduct(id, { ...productData, imageUrl: imageUrl || undefined, minStock }, options);

			if (price !== undefined && price !== null && price >= 0) {
				let priceTiers = await catalogService.getPriceTiers(options).catch(() => []);
				let defaultTier = priceTiers.find(t => t.isDefault && t.isActive);
				if (!defaultTier) {
					defaultTier = priceTiers.find(t => t.isActive);
				}
				if (!defaultTier) {
					defaultTier = await api.post<any>('/price-tiers', { name: 'General', isDefault: true }, options);
				}
				
				if (defaultTier) {
					await catalogService.setProductPrice(id, {
						priceTierId: defaultTier.id,
						price: Number(price)
					}, options);
				}
			}
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al actualizar el producto'
			});
		}

		redirect(303, '/catalogo/productos');
	},

	toggleActive: async ({ params, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		const product = await catalogService.getProductById(id, options);
		await catalogService.updateProduct(id, { isActive: !product.isActive }, options);

		redirect(303, `/catalogo/productos/${id}`);
	}
};
