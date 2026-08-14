import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { salesService } from '$lib/services/sales.service';
import { clientService } from '$lib/services/client.service';
import { catalogService } from '$lib/services/catalog.service';
import type { PageServerLoad, Actions } from './$types';

import { createOrderSchema } from './schema';

export const load: PageServerLoad = async ({ cookies, fetch, locals }) => {
	if (locals.user?.role === 'ADMIN') {
		redirect(303, '/ventas/pedidos?error=no_access');
	}

	const token = cookies.get('jwt');
	const options = { token, fetch };

	const [clients, products] = await Promise.all([
		clientService.findAll({ active: true }, options).catch(() => []),
		catalogService.getProducts(options).catch(() => [])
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
	default: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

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

			// Calcular total provisorio (el backend hace el cálculo final, pero requerimos el pago)
			const total = items.reduce((acc: number, item: any) => acc + (item.quantity * (item.unitPrice || 0)), 0);

			await salesService.createOrder({
				clientId: form.data.clientId,
				items: items,
				notes: form.data.notes,
				status: form.data.status,
				payments: [
					{
						method: form.data.paymentMethod,
						amount: total
					}
				]
			}, options);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al procesar la orden'
			});
		}

		redirect(303, '/ventas/pedidos');
	}
};
