import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { inventoryService } from '$lib/services/inventory.service';
import { catalogService } from '$lib/services/catalog.service';
import type { PageServerLoad, Actions } from './$types';

import { adjustStockSchema } from './schema';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const products = await catalogService.getProducts(options).catch(() => []);
	
	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof adjustStockSchema>, any>(zod(adjustStockSchema));

	return {
		form,
		products
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof adjustStockSchema>, any>(request, zod(adjustStockSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			await inventoryService.adjustStock(form.data, options);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al ajustar el stock. Verifique la concurrencia o límites.'
			});
		}

		redirect(303, '/inventario');
	}
};
