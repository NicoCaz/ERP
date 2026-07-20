import { fail, redirect } from '@sveltejs/kit';
import { logisticsService } from '$lib/services/logistics.service';
import { salesService } from '$lib/services/sales.service';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params, cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };
	const { id } = params;

	try {
		const route = await logisticsService.getRouteById(id, options);
		const orders = await salesService.getOrders(options).catch(() => []);
		
		// Orders eligible for route assignment: CONFIRMED and without any route assigned
		const eligibleOrders = orders.filter((o: any) => o.status === 'CONFIRMED' && !o.deliveryRouteId);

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
			await logisticsService.updateRouteStatus(id, status as any, options);
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al cambiar estado de la ruta.' });
		}
	},

	assignOrders: async ({ params, request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		const data = await request.formData();
		const orderIdsJson = data.get('orderIds')?.toString();

		if (!orderIdsJson) {
			return fail(400, { error: 'No se seleccionaron pedidos.' });
		}

		try {
			const orderIds = JSON.parse(orderIdsJson) as string[];
			if (orderIds.length > 0) {
				await logisticsService.assignOrdersToRoute(id, orderIds, options);
			}
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al asignar pedidos.' });
		}
	},

	removeOrder: async ({ params, request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const { id } = params;

		const data = await request.formData();
		const orderId = data.get('orderId')?.toString();

		if (!orderId) {
			return fail(400, { error: 'Pedido inválido.' });
		}

		try {
			await logisticsService.removeOrderFromRoute(id, orderId, options);
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al quitar pedido.' });
		}
	}
};
