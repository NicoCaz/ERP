import { api } from '$lib/services/api';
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

export const load: PageServerLoad = async ({ cookies, fetch, url }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];

	try {
		const report = await api.get<SalesSummary>(
			`/reports/sales-summary?from=${from}&to=${to}`,
			options
		);
		return { report, from, to };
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
