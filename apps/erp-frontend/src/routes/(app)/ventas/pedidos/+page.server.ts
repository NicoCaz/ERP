import { orderService } from '$lib/server/orders';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const { data: orders } = await orderService.findAll({});
		return {
			orders
		};
	} catch (e) {
		console.error("Error cargando pedidos:", e);
		return {
			orders: []
		};
	}
};
