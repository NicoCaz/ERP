import { fail } from '@sveltejs/kit';
import { driverService, deliveryRouteService } from '$lib/server/logistics';
import { orderService } from '$lib/server/orders';
import { listParams } from '$lib/list-params';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { page, limit } = listParams(url);

	const [{ data: routes, total }, drivers, { data: orders }] = await Promise.all([
		deliveryRouteService.findAll({ page, limit }),
		driverService.findAll(),
		// Los pedidos sin asignar se filtran por estado en la base y sin cortar por pagina:
		// con el limite por defecto, un pedido confirmado viejo desaparecia de esta lista
		// y quedaba sin poder asignarse a ninguna hoja de ruta.
		orderService.findAll({ status: 'CONFIRMED', limit: 10_000 })
	]);

	return {
		routes,
		total,
		limit,
		drivers,
		unassignedOrders: orders.filter((o) => !o.deliveryRouteId)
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
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al crear repartidor.' });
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
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al cambiar estado del repartidor.' });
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

		try {
			const route = await deliveryRouteService.create({
				date,
				driverId,
				vehiclePlate,
				notes
			});

			if (orderIds.length > 0) {
				await deliveryRouteService.assignOrders(route.id, orderIds);
			}

			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al crear hoja de ruta.' });
		}
	}
};
