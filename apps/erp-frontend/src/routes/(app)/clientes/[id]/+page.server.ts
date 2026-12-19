import { error, fail, redirect } from '@sveltejs/kit';
import { clientService } from '$lib/server/clients';
import { BusinessError, catalogService } from '$lib/server/catalog';
import { hasExactCents, isUuid } from '$lib/checkout-guards';
import { clientSchema } from '../nuevo/schema';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	if (!isUuid(params.id)) redirect(303, '/clientes');
	const client = await clientService.findById(params.id).catch(() => redirect(303, '/clientes'));
	const priceTiers = await catalogService.getPriceTiers();
	return { client, priceTiers };
};

export const actions: Actions = {
	updateClient: async ({ params, request }) => {
		if (!isUuid(params.id)) error(404, 'Cliente no encontrado');
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = clientSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		try {
			await clientService.update(params.id, parsed.data);
		} catch (err) {
			return fail(400, { values, error: err instanceof Error ? err.message : 'Error al actualizar el cliente' });
		}

		redirect(303, '/clientes');
	},

	registerPayment: async ({ params, request }) => {
		if (!isUuid(params.id)) error(404, 'Cliente no encontrado');
		const data = await request.formData();
		const amount = Number(data.get('amount'));
		const description = data.get('description')?.toString() || undefined;

		if (!data.get('amount') || !Number.isFinite(amount) || amount <= 0 || amount > 9_999_999_999.99 || !hasExactCents(amount)) {
			return fail(400, { paymentError: 'Importe de pago inválido: mayor a 0 y con hasta 2 decimales.' });
		}

		try {
			await clientService.registerPayment(params.id, amount, description);
			return { success: true };
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { paymentError: err.message });
			return fail(400, { paymentError: err instanceof Error ? err.message : 'Error al registrar el pago.' });
		}
	}
};
