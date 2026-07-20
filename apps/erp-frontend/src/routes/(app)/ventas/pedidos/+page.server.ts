import { salesService } from '$lib/services/sales.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const orders = await salesService.getOrders(options);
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
