import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { clientSchema } from '../nuevo/schema';
import type { PageServerLoad, Actions } from './$types';
import { fail, redirect } from '@sveltejs/kit';

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;

	try {
		const client = await clientService.findById(id);
		const priceTiers = await catalogService.getPriceTiers().catch(() => []);
		const ledger = { balance: client.balance };

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(client, zod(clientSchema));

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
	updateClient: async ({ params, request }) => {
		const { id } = params;

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(request, zod(clientSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			const data = form.data as any;
			await clientService.update(id, {
				...data,
				businessName: data.businessName || undefined,
				phone: data.phone || undefined,
				address: data.address || undefined,
				cuit: data.cuit || undefined,
				email: data.email || undefined
			});
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al actualizar el cliente'
			});
		}

		redirect(303, '/clientes');
	},

	registerPayment: async ({ params, request }) => {
		const { id } = params;

		const data = await request.formData();
		const amountStr = data.get('amount')?.toString();
		const description = data.get('description')?.toString() || undefined;

		if (!amountStr || isNaN(Number(amountStr)) || Number(amountStr) <= 0) {
			return fail(400, { error: 'Importe de pago inválido.' });
		}

		try {
			await clientService.registerPayment(id, Number(amountStr), description);
			return { success: true, message: 'Pago registrado exitosamente.' };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al registrar el pago.' });
		}
	}
};
