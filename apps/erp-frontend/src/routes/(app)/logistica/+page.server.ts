import { fail } from '@sveltejs/kit';
import { driverService, deliveryRouteService } from '$lib/server/logistics';
import { orderService } from '$lib/server/orders';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const { data: routes } = await deliveryRouteService.findAll().catch(() => ({ data: [] }));
		const drivers = await driverService.findAll(false).catch(() => []);
		const { data: orders } = await orderService.findAll({}).catch(() => ({ data: [] }));

		// Unassigned confirmed orders eligible for a delivery route
		const unassignedOrders = orders.filter((o: any) => o.status === 'CONFIRMED' && !o.deliveryRouteId);

		return {
			routes,
			drivers,
			unassignedOrders
		};
	} catch (e) {
		console.error("Error loading logistics data:", e);
		return {
			routes: [],
			drivers: [],
			unassignedOrders: []
		};
	}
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
			return { success: true, message: 'Repartidor creado.' };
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
		const selectedOrdersJson = data.get('orderIds')?.toString();

		if (!date || !driverId) {
			return fail(400, { error: 'Fecha y Repartidor son requeridos.' });
		}

		try {
			const route = await deliveryRouteService.create({
				date: new Date(date).toISOString(),
				driverId,
				vehiclePlate,
				notes
			});

			if (selectedOrdersJson) {
				const orderIds = JSON.parse(selectedOrdersJson) as string[];
				if (orderIds.length > 0) {
					await deliveryRouteService.assignOrders(route.id, orderIds);
				}
			}

			return { success: true, message: 'Hoja de ruta creada.' };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al crear hoja de ruta.' });
		}
	}
};
