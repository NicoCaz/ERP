import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { driverService, deliveryRouteService } from '$lib/server/logistics';
import { orderService } from '$lib/server/orders';
import { listParams } from '$lib/list-params';
import { isIsoDate } from '$lib/pos-invoicing';
import { forDelivery } from '$lib/delivery';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);

	const [{ data: routes, total }, drivers, { data: orders }] = await Promise.all([
		// The default column (date) is newest-first unless `?sort=asc`.
		deliveryRouteService.findAll({ page, limit, search: q || undefined, order, desc: order ? desc : url.searchParams.get('sort') !== 'asc' }),
		driverService.findAll(),
		// Filtered in SQL and not cut by page: with the default limit an old confirmed order
		// disappeared from this list and could never be assigned. Oldest first.
		orderService.findAll({ toDeliver: true, desc: false, limit: 10_000 })
	]);

	return {
		routes,
		total,
		limit,
		drivers,
		unassignedOrders: orders.map(forDelivery)
	};
};

export const actions: Actions = {
	createDriver: async ({ request }) => {
		const data = await request.formData();
		const name = data.get('name')?.toString();
		const phone = data.get('phone')?.toString() || undefined;

		if (!name) {
			return fail(400, { error: 'Nombre es requerido.' });
		}

		try {
			await driverService.create({ name, phone });
			return { success: true };
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: userMessage(err, 'Error al crear repartidor.') });
		}
	},

	updateDriverStatus: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id')?.toString();
		const isActive = data.get('isActive')?.toString() === 'true';

		if (!id) {
			return fail(400, { error: 'ID es requerido.' });
		}

		try {
			await driverService.update(id, { isActive });
			return { success: true };
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: userMessage(err, 'Error al cambiar estado del repartidor.') });
		}
	},

	createRoute: async ({ request }) => {
		const data = await request.formData();

		const date = data.get('date')?.toString();
		const driverId = data.get('driverId')?.toString();
		const vehiclePlate = data.get('vehiclePlate')?.toString() || undefined;
		const notes = data.get('notes')?.toString() || undefined;
		const orderIds = data.getAll('orderIds').map(String);

		if (!date || !driverId) {
			return fail(400, { error: 'Fecha y Repartidor son requeridos.' });
		}
		if (!isIsoDate(date)) {
			return fail(400, { error: 'Fecha inválida.' });
		}

		let route;
		try {
			route = await deliveryRouteService.create({ date, driverId, vehiclePlate, notes }, orderIds);
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: userMessage(err, 'Error al crear hoja de ruta.') });
		}
		redirect(303, `/logistica/hojas/${route.id}`);
	}
};
