import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, isRedirect, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { inventoryService } from '$lib/server/inventory';
import { BusinessError, catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

const adjustStockSchema = z.object({
	productId: z.string({ required_error: 'Debes seleccionar un producto' }).uuid('Debes seleccionar un producto'),
	// COST fixes a wrong cost and leaves the stock alone.
	direction: z.enum(['IN', 'OUT', 'COST'], { message: 'Elegí qué querés corregir' }),
	// Always positive; the server applies the sign from `direction`.
	quantity: z.coerce.number().int('Debe ser un número entero').positive('La cantidad debe ser mayor a cero').optional(),
	reference: z.string().min(5, 'Indicá un motivo (min. 5 caracteres)').max(500, 'Demasiado largo'),
	// vacío = no tocar el costo promedio
	avgCost: z.preprocess(
		(v) => (v === '' ? undefined : v),
		z.coerce.number().min(0, 'El costo no puede ser negativo').optional()
	)
}).superRefine((v, ctx) => {
	if (v.direction !== 'COST' && v.quantity === undefined)
		ctx.addIssue({ code: 'custom', path: ['quantity'], message: 'Escribí la cantidad' });
	if (v.direction === 'COST' && !v.avgCost)
		ctx.addIssue({ code: 'custom', path: ['avgCost'], message: 'Escribí el costo nuevo' });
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
			const { direction, quantity = 0, ...rest } = parsed.data;
			if (direction === 'COST') {
				if (!(await inventoryService.getByProductId(rest.productId)))
					return fail(400, { values, error: 'Este producto todavía no tiene stock cargado. Contalo primero en Contar Stock.' });
				await inventoryService.setAvgCost(rest.productId, { avgCost: rest.avgCost!, reason: rest.reference }, locals.user?.id);
				redirect(303, '/inventario');
			}
			// Stock change and avg cost correction run in one transaction.
			await inventoryService.adjustStock(
				{ ...rest, submitKey: values.submitKey, quantity: direction === 'OUT' ? -quantity : quantity },
				locals.user?.id
			);
		} catch (err) {
			reportHandledError(err);
			if (isRedirect(err)) throw err;
			return fail(err instanceof BusinessError ? err.status : 400, {
				values,
				error: userMessage(err, 'Error al ajustar el stock. Verifique la concurrencia o límites.')
			});
		}

		redirect(303, '/inventario');
	}
};
