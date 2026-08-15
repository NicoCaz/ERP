import { reportsService } from '$lib/server/reports';
import type { PageServerLoad } from './$types';

export interface SalesSummary {
	totalRevenue: number;
	totalProfit: number;
	marginPercent: number;
	averageTicket: number;
	totalSales: number;
	byPaymentMethod: PaymentMethodSummary[];
	topProducts: TopProduct[];
}

export interface PaymentMethodSummary {
	method: string;
	total: number;
	count: number;
}

export interface TopProduct {
	name: string;
	units: number;
	revenue: number;
	cost: number;
	margin: number;
}

export interface DailySegmentSummary {
	segment: string;
	total: number;
	count: number;
}

export const load: PageServerLoad = async ({ url }) => {
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const day = url.searchParams.get('day') || now.toISOString().split('T')[0];

	const dailyBreakdown = await reportsService
		.getDailySalesBreakdown(day)
		.then((d) => ({
			date: d.date,
			totalRevenue: Number(d.totalRevenue),
			salesCount: d.salesCount,
			segments: d.segments.map((s) => ({
				segment: s.segment,
				total: Number(s.total),
				count: s.count
			})) satisfies DailySegmentSummary[]
		}))
		.catch((e) => {
			console.error('Error cargando resumen diario:', e);
			return { date: day, totalRevenue: 0, salesCount: 0, segments: [] as DailySegmentSummary[] };
		});

	try {
		const r = await reportsService.getSalesSummary(from, to);
		const report: SalesSummary = {
			totalRevenue: Number(r.totalRevenue),
			totalProfit: Number(r.grossProfit),
			marginPercent: Number(r.marginPercent),
			averageTicket: Number(r.averageTicket),
			totalSales: r.salesCount,
			byPaymentMethod: r.byPaymentMethod.map((pm) => ({
				method: pm.method,
				total: Number(pm.total),
				count: pm.count
			})),
			topProducts: r.topProducts.map((p) => ({
				name: p.name,
				units: p.unitsSold,
				revenue: Number(p.revenue),
				cost: Number(p.cost),
				margin: Number(p.margin)
			}))
		};
		return { report, from, to, dailyBreakdown };
	} catch (e) {
		console.error('Error cargando reporte:', e);
		return {
			report: {
				totalRevenue: 0,
				totalProfit: 0,
				marginPercent: 0,
				averageTicket: 0,
				totalSales: 0,
				byPaymentMethod: [],
				topProducts: []
			} satisfies SalesSummary,
			from,
			to,
			dailyBreakdown
		};
	}
};
