import { redirect, fail } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;

	try {
		const order = await orderService.findById(id);
		return {
			order
		};
	} catch (e) {
		console.error("Error loading order:", e);
		redirect(303, '/ventas/pedidos');
	}
};

export const actions: Actions = {
	updateStatus: async ({ params, request, locals }) => {
		const { id } = params;

		const data = await request.formData();
		const status = data.get('status')?.toString();

		if (!status) {
			return fail(400, { error: 'Estado inválido.' });
		}

		try {
			if (status === 'CANCELLED') {
				await orderService.cancelOrder(id, undefined, locals.user?.id);
			} else {
				await orderService.updateStatus(id, status as any);
			}
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al actualizar el estado.' });
		}

		return { success: true };
	}
};
