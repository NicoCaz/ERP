import { reportsService } from '$lib/server/reports';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const day = url.searchParams.get('day') || now.toISOString().split('T')[0];

	const [d, r] = await Promise.all([
		reportsService.getDailySalesBreakdown(day),
		reportsService.getSalesSummary(from, to)
	]);

	const dailyBreakdown = {
		date: d.date,
		totalRevenue: Number(d.totalRevenue),
		salesCount: d.salesCount,
		segments: d.segments.map((s) => ({ segment: s.segment, total: Number(s.total), count: s.count }))
	};
	const report = {
		totalRevenue: Number(r.totalRevenue),
		totalProfit: Number(r.grossProfit),
		marginPercent: Number(r.marginPercent),
		averageTicket: Number(r.averageTicket),
		totalSales: r.salesCount,
		byPaymentMethod: r.byPaymentMethod.map((pm) => ({ method: pm.method, total: Number(pm.total), count: pm.count })),
		topProducts: r.topProducts.map((p) => ({
			name: p.name,
			units: p.unitsSold,
			revenue: Number(p.revenue),
			cost: Number(p.cost),
			margin: Number(p.margin)
		}))
	};
	return { report, from, to, dailyBreakdown };
};
