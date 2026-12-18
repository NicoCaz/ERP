import { fail, redirect } from '@sveltejs/kit';
import { deliveryRouteService } from '$lib/server/logistics';
import { orderService } from '$lib/server/orders';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const route = await deliveryRouteService.findById(params.id).catch(() => redirect(303, '/logistica'));
	// Filtered in SQL and not cut by page: with the default limit an old confirmed order
	// never showed up as assignable to this route.
	const { data: eligibleOrders } = await orderService.findAll({ status: 'CONFIRMED', unassignedOnly: true, limit: 10_000 });

	return { route, eligibleOrders };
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

		const orderIds = (await request.formData()).getAll('orderIds').map(String);

		if (orderIds.length === 0) {
			return fail(400, { error: 'No se seleccionaron pedidos.' });
		}

		try {
			await deliveryRouteService.assignOrders(id, orderIds);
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
