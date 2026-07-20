import { clientService } from '$lib/services/client.service';
import { catalogService } from '$lib/services/catalog.service';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { clientSchema } from '../nuevo/schema';
import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ params, cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };
	const { id } = params;

	try {
		const client = await clientService.findById(id, options);
		const priceTiers = await catalogService.getPriceTiers(options).catch(() => []);
		const ledger = await clientService.getLedger(id, options).catch(() => null);

		// Convert Decimal creditLimit string to number for Zod compatibility
		const clientData = {
			...client,
			creditLimit: Number(client.creditLimit)
		};

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(clientData, zod(clientSchema));

		return {
			client,
			priceTiers,
			ledger,
			form
		};
	} catch (e) {
		console.error("Error loading client details:", e);
		redirect(303, '/clientes');
	}
};

export const actions: Actions = {
	updateClient: async ({ params, request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(request, zod(clientSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			await clientService.update(id, form.data, options);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al actualizar el cliente'
			});
		}

		redirect(303, '/clientes');
	},

	registerPayment: async ({ params, request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		const data = await request.formData();
		const amountStr = data.get('amount')?.toString();
		const description = data.get('description')?.toString() || undefined;

		if (!amountStr || isNaN(Number(amountStr)) || Number(amountStr) <= 0) {
			return fail(400, { error: 'Importe de pago inválido.' });
		}

		try {
			await clientService.registerPayment(id, Number(amountStr), description, options);
			return { success: true, message: 'Pago registrado exitosamente.' };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al registrar el pago.' });
		}
	}
};
