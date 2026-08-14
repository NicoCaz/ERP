import { fail, redirect } from '@sveltejs/kit';
import { deliveryRouteService } from '$lib/server/logistics';
import { orderService } from '$lib/server/orders';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;

	try {
		const route = await deliveryRouteService.findById(id);
		// Se filtra por estado en la base y sin cortar por pagina: con el limite por defecto,
		// un pedido confirmado viejo no aparecia como asignable a esta hoja de ruta.
		const { data: orders } = await orderService
			.findAll({ status: 'CONFIRMED', limit: 10_000 })
			.catch(() => ({ data: [] }));

		const eligibleOrders = orders.filter((o: any) => !o.deliveryRouteId);

		return {
			route,
			eligibleOrders
		};
	} catch (e) {
		console.error("Error loading route details:", e);
		redirect(303, '/logistica');
	}
};

export const actions: Actions = {
	updateStatus: async ({ params, request }) => {
		const { id } = params;

		const data = await request.formData();
		const status = data.get('status')?.toString();

		if (!status) {
			return fail(400, { error: 'Estado inválido.' });
		}

		try {
			await deliveryRouteService.updateStatus(id, status as any);
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al cambiar estado de la ruta.' });
		}
	},

	assignOrders: async ({ params, request }) => {
		const { id } = params;

		const data = await request.formData();
		const orderIdsJson = data.get('orderIds')?.toString();

		if (!orderIdsJson) {
			return fail(400, { error: 'No se seleccionaron pedidos.' });
		}

		try {
			const orderIds = JSON.parse(orderIdsJson) as string[];
			if (orderIds.length > 0) {
				await deliveryRouteService.assignOrders(id, orderIds);
			}
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al asignar pedidos.' });
		}
	},

	removeOrder: async ({ params, request }) => {
		const { id } = params;

		const data = await request.formData();
		const orderId = data.get('orderId')?.toString();

		if (!orderId) {
			return fail(400, { error: 'Pedido inválido.' });
		}

		try {
			await deliveryRouteService.removeOrder(id, orderId);
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al quitar pedido.' });
		}
	}
};
