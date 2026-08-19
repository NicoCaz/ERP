import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { catalogService } from '$lib/server/catalog';
import { offersService } from '$lib/server/offers';
import type { PageServerLoad, Actions } from './$types';

import { offerSchema, type ComboItemInput, type QtyScaleInput } from './schema';

export const load: PageServerLoad = async () => {
	const { data: products } = await catalogService.getProducts({ limit: 1000 });

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof offerSchema>, any>(zod(offerSchema));

	return {
		form,
		products
	};
};

function productNameById(
	products: Array<{ id: string; name: string }>,
	productId: string
): string {
	return products.find((p) => p.id === productId)?.name ?? 'Producto';
}

function offerName(base: string, productName: string, qty: number, multiple: boolean): string {
	const stem = base.trim() || productName;
	return multiple ? `${stem} x${qty}` : stem;
}

export const actions: Actions = {
	default: async ({ request }) => {
		const { data: products } = await catalogService.getProducts({ limit: 1000 });
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof offerSchema>, any>(request, zod(offerSchema));

		if (!form.valid) {
			return fail(400, { form, error: '' });
		}

		try {
			if (form.data.type === 'QTY_BREAK') {
				const scales = JSON.parse(form.data.itemsJson) as QtyScaleInput[];
				if (!Array.isArray(scales) || scales.length === 0) {
					return fail(400, { form, error: 'Agregá al menos una escala de cantidad.' });
				}
				const invalid = scales.some(
					(s) => !s.productId || !Number.isFinite(s.quantity) || s.quantity < 1 || s.totalPrice < 0
				);
				if (invalid) {
					return fail(400, { form, error: 'Cada escala necesita producto, cantidad ≥ 1 y precio.' });
				}

				const multiple = scales.length > 1;
				await offersService.createOffers(
					scales.map((scale) => ({
						name: offerName(
							form.data.name,
							productNameById(products, scale.productId),
							scale.quantity,
							multiple
						),
						type: 'QTY_BREAK',
						totalPrice: scale.totalPrice,
						items: [{ productId: scale.productId, quantity: scale.quantity }]
					}))
				);
			} else {
				const items = JSON.parse(form.data.itemsJson) as ComboItemInput[];
				if (!Array.isArray(items) || items.length === 0) {
					return fail(400, { form, error: 'Agregá al menos un producto al combo.' });
				}

				await offersService.createOffer({
					name: form.data.name.trim(),
					type: 'COMBO',
					totalPrice: form.data.totalPrice,
					items
				});
			}
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al crear la oferta'
			});
		}

		redirect(303, '/catalogo/ofertas');
	}
};
