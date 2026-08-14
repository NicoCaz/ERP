import { error, redirect, fail } from '@sveltejs/kit';
import { salesService } from '$lib/services/sales.service';
import { api } from '$lib/services/api';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params, cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };
	const { id } = params;

	try {
		const order = await salesService.getOrderById(id, options);
		return {
			order
		};
	} catch (e) {
		console.error("Error loading order:", e);
		redirect(303, '/ventas/pedidos');
	}
};

export const actions: Actions = {
	updateStatus: async ({ params, request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		const data = await request.formData();
		const status = data.get('status')?.toString();

		if (!status) {
			return fail(400, { error: 'Estado inválido.' });
		}

		try {
			if (status === 'CANCELLED') {
				await api.post(`/orders/${id}/cancel`, {}, options);
			} else {
				await api.patch(`/orders/${id}/status`, { status }, options);
			}
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al actualizar el estado.' });
		}

		return { success: true };
	}
};
