import { reportsService } from '$lib/server/reports';
import { todayInArgentina } from '$lib/pos-invoicing';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const today = todayInArgentina();
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || today;
	const day = url.searchParams.get('day') || today;

	const [d, r] = await Promise.all([
		reportsService.getDailySalesBreakdown(day),
		reportsService.getSalesSummary(from, to)
	]);

	const dailyBreakdown = {
		date: d.date,
		totalRevenue: Number(d.totalRevenue),
		salesCount: d.salesCount,
		averageTicket: Number(d.averageTicket ?? 0),
		grossProfit: Number(d.grossProfit ?? 0),
		marginPercent: Number(d.marginPercent ?? 0),
		totalMinorista: Number(d.totalMinorista ?? 0),
		totalMayorista: Number(d.totalMayorista ?? 0),
		totalCashIn: Number(d.totalCashIn ?? 0),
		totalCredit: Number(d.totalCredit ?? 0),
		totalByMethod: d.totalByMethod ?? {},
		cajas: (d.cajas ?? []).map((c: any) => ({
			key: c.key,
			label: c.label,
			salesCount: c.salesCount,
			totalRevenue: Number(c.totalRevenue),
			grossProfit: Number(c.grossProfit),
			marginPercent: Number(c.marginPercent),
			averageTicket: Number(c.averageTicket),
			minorista: {
				count: c.minorista.count,
				total: Number(c.minorista.total),
				percent: Number(c.minorista.percent),
			},
			mayorista: {
				count: c.mayorista.count,
				total: Number(c.mayorista.total),
				percent: Number(c.mayorista.percent),
			},
			byMethod: c.byMethod as Record<string, { total: number; count: number }>,
			cashInTotal: Number(c.cashInTotal),
			creditTotal: Number(c.creditTotal),
			session: c.session
				? {
						status: c.session.status,
						cajeroName: c.session.cajeroName,
						openingCash: Number(c.session.openingCash),
						closingCash: c.session.closingCash != null ? Number(c.session.closingCash) : null,
						totalWithdrawn: Number(c.session.totalWithdrawn),
						expectedCash: c.session.expectedCash != null ? Number(c.session.expectedCash) : null,
						difference: c.session.difference != null ? Number(c.session.difference) : null,
					}
				: null,
			products: c.products.map((p: any) => ({
				productId: p.productId,
				name: p.name,
				sku: p.sku,
				unitsSold: p.unitsSold,
				revenue: Number(p.revenue),
				cost: Number(p.cost),
				grossProfit: Number(p.grossProfit),
				marginPercent: Number(p.marginPercent),
			})),
		})),
		segments: d.segments.map((s: any) => ({ segment: s.segment, total: Number(s.total), count: s.count })),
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
