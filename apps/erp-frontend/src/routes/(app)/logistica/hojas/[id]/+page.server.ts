import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { deliveryRouteService } from '$lib/server/logistics';
import { orderService } from '$lib/server/orders';
import { clientService } from '$lib/server/clients';
import { forDelivery, isWalkIn } from '$lib/delivery';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const route = await deliveryRouteService.findById(params.id).catch((err) => {
		reportHandledError(err);
		redirect(303, '/logistica');
	});
	const { data: eligibleOrders } = await orderService.findAll({ toDeliver: true, desc: false, limit: 10_000 });

	return { route: { ...route, orders: route.orders.map(forDelivery) }, eligibleOrders: eligibleOrders.map(forDelivery) };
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
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: userMessage(err, 'Error al cambiar estado de la ruta.') });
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
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: userMessage(err, 'Error al asignar pedidos.') });
		}
	},

	saveContact: async ({ params, request }) => {
		const data = await request.formData();
		const clientId = data.get('clientId')?.toString();
		// Blank fields are left as they were.
		const address = data.get('address')?.toString().trim() || undefined;
		const phone = data.get('phone')?.toString().trim() || undefined;
		if (!address && !phone) return fail(400, { error: 'Escribí la dirección o el teléfono.' });

		const route = await deliveryRouteService.findById(params.id).catch((err) => {
			reportHandledError(err);
			redirect(303, '/logistica');
		});
		const order = route.orders.find((o) => o.clientId === clientId);
		if (!order) return fail(400, { error: 'El cliente no está en este reparto.' });
		if (isWalkIn(order)) return fail(400, { error: 'No se pueden guardar datos de contacto en Consumidor Final.' });

		await clientService.update(order.clientId, { address, phone });
		return { success: true };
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
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: userMessage(err, 'Error al quitar pedido.') });
		}
	}
};
