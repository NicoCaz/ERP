import { salesService } from '$lib/services/sales.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const orders = await salesService.getOrders(options).catch(() => []);

		const today = new Date().toDateString();
		const todayOrders = orders.filter(
			(o: any) => new Date(o.createdAt).toDateString() === today && o.status !== 'CANCELLED'
		);

		const todaySalesTotal = todayOrders.reduce((sum: number, o: any) => sum + Number(o.total), 0);
		
		const activeOrdersCount = todayOrders.filter(
			(o: any) => o.status === 'PENDING' || o.status === 'CONFIRMED'
		).length;

		// Sum payments of today
		let todayPaymentsTotal = 0;
		for (const order of todayOrders) {
			if (order.payments) {
				for (const p of order.payments) {
					todayPaymentsTotal += Number(p.amount);
				}
			}
		}

		return {
			todaySalesTotal,
			activeOrdersCount,
			todayPaymentsTotal
		};
	} catch (e) {
		console.error("Error loading dashboard metrics:", e);
		return {
			todaySalesTotal: 0,
			activeOrdersCount: 0,
			todayPaymentsTotal: 0
		};
	}
};
