import { api } from '$lib/services/api';
import type { PageServerLoad } from './$types';

interface BackendSalesSummary {
	totalRevenue: string;
	totalCost: string;
	grossProfit: string;
	marginPercent: string;
	averageTicket: string;
	salesCount: number;
	byPaymentMethod: Array<{ method: string; total: string; count: number }>;
	topProducts: Array<{
		productId: string;
		name: string;
		unitsSold: number;
		revenue: string;
		cost: string;
		margin: string;
	}>;
}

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

function toSalesSummary(r: BackendSalesSummary): SalesSummary {
	return {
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
}

export const load: PageServerLoad = async ({ cookies, fetch, url }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];

	try {
		const raw = await api.get<BackendSalesSummary>(
			`/reports/sales-summary?from=${from}&to=${to}`,
			options
		);
		return { report: toSalesSummary(raw), from, to };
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
			to
		};
	}
};
