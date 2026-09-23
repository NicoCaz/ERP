import { orderService } from '$lib/server/orders';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	// ponytail: mira solo los últimos 50 pedidos (default de findAll) y "hoy" en la zona del server;
	// con más de 50 pedidos por día o un corte a UTC−3, filtrar por fecha en la base.
	const { data: orders } = await orderService.findAll({});
	const today = new Date().toDateString();
	const todayOrders = orders.filter((o) => o.createdAt.toDateString() === today && o.status !== 'CANCELLED');

	return {
		todaySalesTotal: todayOrders.reduce((sum, o) => sum + Number(o.total), 0),
		activeOrdersCount: todayOrders.filter((o) => o.status === 'PENDING' || o.status === 'CONFIRMED').length,
		todayPaymentsTotal: todayOrders.flatMap((o) => o.payments).reduce((sum, p) => sum + Number(p.amount), 0)
	};
};
