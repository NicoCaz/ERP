import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { inventoryService } from '$lib/server/inventory';
import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

import { adjustStockSchema } from './schema';

export const load: PageServerLoad = async () => {
	// Selector de producto: necesita el catalogo completo, no la primera pagina.
	const { data: products } = await catalogService
		.getProducts({ limit: 10_000 })
		.catch(() => ({ data: [] }));

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof adjustStockSchema>, any>(zod(adjustStockSchema));

	return {
		form,
		products
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof adjustStockSchema>, any>(request, zod(adjustStockSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			const data = form.data as any;
			const { avgCost, ...adjustData } = data;
			const userId = locals.user?.id;

			// 1. Process adjustment
			await inventoryService.adjustStock(adjustData, userId);

			// 2. If avgCost is specified and differs from current, update it
			if (avgCost !== undefined && avgCost !== null) {
				const currentInventory = await inventoryService.getByProductId(adjustData.productId);
				const currentAvgCost = currentInventory ? Number(currentInventory.avgCost) : 0;

				if (Number(avgCost) !== currentAvgCost) {
					await inventoryService.setAvgCost(
						adjustData.productId,
						{ avgCost: Number(avgCost), reason: adjustData.reference },
						userId
					);
				}
			}
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al ajustar el stock. Verifique la concurrencia o límites.'
			});
		}

		redirect(303, '/inventario');
	}
};
