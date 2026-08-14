import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { orderService } from '$lib/server/orders';
import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

import { createOrderSchema } from './schema';

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user?.role === 'ADMIN') {
		redirect(303, '/ventas/pedidos?error=no_access');
	}

	// Los dos son selectores: necesitan la lista completa, no la primera pagina.
	const [{ data: clients }, { data: products }] = await Promise.all([
		clientService.findAll({ active: true, limit: 10_000 }).catch(() => ({ data: [] })),
		catalogService.getProducts({ limit: 10_000 }).catch(() => ({ data: [] }))
	]);

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof createOrderSchema>, any>(zod(createOrderSchema));

	return {
		form,
		clients,
		products
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof createOrderSchema>, any>(request, zod(createOrderSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			const items = JSON.parse(form.data.cartJson);
			if (!Array.isArray(items) || items.length === 0) {
				throw new Error("El carrito está vacío");
			}

			// Calcular total provisorio (el servidor hace el cálculo final, pero requerimos el pago)
			const total = items.reduce((acc: number, item: any) => acc + (item.quantity * (item.unitPrice || 0)), 0);

			await orderService.createOrder(
				{
					clientId: form.data.clientId,
					items,
					notes: form.data.notes,
					status: form.data.status as any,
					payments: [
						{
							method: form.data.paymentMethod,
							amount: total
						}
					]
				},
				locals.user?.id
			);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al procesar la orden'
			});
		}

		redirect(303, '/ventas/pedidos');
	}
};
