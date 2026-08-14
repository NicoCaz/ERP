import { orderService } from '$lib/server/orders';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const page = Number(url.searchParams.get('page')) || 1;
	const limit = Number(url.searchParams.get('limit')) || 50;

	try {
		const { data: orders, total } = await orderService.findAll({
			search: q || undefined,
			page,
			limit
		});
		return { orders, total, page, limit, q };
	} catch (e) {
		console.error("Error cargando pedidos:", e);
		return { orders: [], total: 0, page, limit, q };
	}
};
