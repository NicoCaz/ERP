import { fail } from '@sveltejs/kit';
import { logisticsService } from '$lib/services/logistics.service';
import { salesService } from '$lib/services/sales.service';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const routes = await logisticsService.getRoutes(options).catch(() => []);
		const drivers = await logisticsService.getDrivers(undefined, options).catch(() => []);
		const orders = await salesService.getOrders(options).catch(() => []);
		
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
	createDriver: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const data = await request.formData();
		const name = data.get('name')?.toString();
		const phone = data.get('phone')?.toString() || undefined;

		if (!name) {
			return fail(400, { error: 'Nombre es requerido.' });
		}

		try {
			await logisticsService.createDriver({ name, phone }, options);
			return { success: true, message: 'Repartidor creado.' };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al crear repartidor.' });
		}
	},

	updateDriverStatus: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
		const data = await request.formData();
		const id = data.get('id')?.toString();
		const isActive = data.get('isActive')?.toString() === 'true';

		if (!id) {
			return fail(400, { error: 'ID es requerido.' });
		}

		try {
			await logisticsService.updateDriver(id, { isActive }, options);
			return { success: true };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al cambiar estado del repartidor.' });
		}
	},

	createRoute: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };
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
			// 1. Create delivery route
			const route = await logisticsService.createRoute({
				date: new Date(date).toISOString(),
				driverId,
				vehiclePlate,
				notes
			}, options);

			// 2. Assign orders if selected
			if (selectedOrdersJson) {
				const orderIds = JSON.parse(selectedOrdersJson) as string[];
				if (orderIds.length > 0) {
					await logisticsService.assignOrdersToRoute(route.id, orderIds, options);
				}
			}

			return { success: true, message: 'Hoja de ruta creada.' };
		} catch (err: any) {
			return fail(400, { error: err.message || 'Error al crear hoja de ruta.' });
		}
	}
};
