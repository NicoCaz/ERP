import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { catalogService } from '$lib/server/catalog';
import { offersService } from '$lib/server/offers';
import type { PageServerLoad, Actions } from './$types';

import { offerSchema } from './schema';

export const load: PageServerLoad = async () => {
	const { data: products } = await catalogService.getProducts({ limit: 1000 });

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof offerSchema>, any>(zod(offerSchema));

	return {
		form,
		products
	};
};

export const actions: Actions = {
	default: async ({ request }) => {
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof offerSchema>, any>(request, zod(offerSchema));

		if (!form.valid) {
			return fail(400, { form, error: '' });
		}

		try {
			const items = JSON.parse(form.data.itemsJson) as Array<{
				productId: string;
				quantity: number;
			}>;

			await offersService.createOffer({
				name: form.data.name,
				type: form.data.type,
				totalPrice: form.data.totalPrice,
				items
			});
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al crear la oferta'
			});
		}

		redirect(303, '/catalogo/ofertas');
	}
};
