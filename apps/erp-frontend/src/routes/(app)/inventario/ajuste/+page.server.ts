import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { inventoryService } from '$lib/server/inventory';
import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

const adjustStockSchema = z.object({
	productId: z.string({ required_error: 'Debes seleccionar un producto' }).uuid('Debes seleccionar un producto'),
	quantity: z.coerce
		.number()
		.int('Debe ser un número entero')
		.refine((val) => val !== 0, 'La cantidad no puede ser cero'),
	reference: z.string().min(5, 'Indicá un motivo (min. 5 caracteres)').max(500, 'Demasiado largo'),
	// vacío = no tocar el costo promedio
	avgCost: z.preprocess(
		(v) => (v === '' ? undefined : v),
		z.coerce.number().min(0, 'El costo no puede ser negativo').optional()
	)
});

export const load: PageServerLoad = async () => {
	// Selector de producto: necesita el catalogo completo, no la primera pagina.
	const { data: products } = await catalogService.getProducts({ limit: 10_000 });
	return { products };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = adjustStockSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		try {
			const { avgCost, ...adjustData } = parsed.data;
			const userId = locals.user?.id;

			// 1. Process adjustment
			await inventoryService.adjustStock(adjustData, userId);

			// 2. If avgCost is specified and differs from current, update it
			if (avgCost !== undefined) {
				const currentInventory = await inventoryService.getByProductId(adjustData.productId);
				const currentAvgCost = currentInventory ? Number(currentInventory.avgCost) : 0;

				if (avgCost !== currentAvgCost) {
					await inventoryService.setAvgCost(
						adjustData.productId,
						{ avgCost, reason: adjustData.reference },
						userId
					);
				}
			}
		} catch (err) {
			return fail(400, {
				values,
				error: err instanceof Error ? err.message : 'Error al ajustar el stock. Verifique la concurrencia o límites.'
			});
		}

		redirect(303, '/inventario');
	}
};
