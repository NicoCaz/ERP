import { error } from '@sveltejs/kit';
import { reportsService } from '$lib/server/reports';
import { daysBetweenIso, isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const today = todayInArgentina();
	const thirtyDaysAgo = todayInArgentina(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));

	const from = url.searchParams.get('from') || thirtyDaysAgo;
	const to = url.searchParams.get('to') || today;
	const day = url.searchParams.get('day') || today;
	if (![from, to, day].every(isIsoDate)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	if (to < from) error(400, 'La fecha "hasta" es anterior a "desde".');
	if (daysBetweenIso(from, to) > 366) error(400, 'El rango no puede superar 366 días.');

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
		estimatedCost: d.estimatedCost,
		uncostedRevenue: d.uncostedRevenue,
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
						cashRevenue: Number(c.session.cashRevenue),
						totalDebtCollected: Number(c.session.totalDebtCollected),
						totalDebtQr: Number(c.session.totalDebtQr),
						totalWithdrawn: Number(c.session.totalWithdrawn),
						expectedCash: c.session.expectedCash != null ? Number(c.session.expectedCash) : null,
						rawDifference: c.session.rawDifference != null ? Number(c.session.rawDifference) : null,
						reconciliationAmount: Number(c.session.reconciliationAmount ?? 0),
						reconciliations: ((c.session.reconciliations ?? []) as Array<{
							sessionId: string;
							amount: number;
							note: string;
							reconciledAt: Date | string | null;
							reconciledBy: string | null;
						}>).map((rec) => ({
							sessionId: String(rec.sessionId),
							amount: Number(rec.amount),
							note: String(rec.note ?? ''),
							reconciledAt: rec.reconciledAt ?? null,
							reconciledBy: rec.reconciledBy ?? null,
						})),
						openedDateFrom: typeof c.session.openedDateFrom === 'string' ? c.session.openedDateFrom : null,
						openedDateTo: typeof c.session.openedDateTo === 'string' ? c.session.openedDateTo : null,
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
				costEstimated: Boolean(p.costEstimated),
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
		estimatedCost: r.estimatedCost,
		uncostedRevenue: r.uncostedRevenue,
		averageTicket: Number(r.averageTicket),
		totalSales: r.salesCount,
		byPaymentMethod: r.byPaymentMethod.map((pm) => ({ method: pm.method, total: Number(pm.total), count: pm.count })),
		topProducts: r.topProducts.map((p) => ({
			name: p.name,
			units: p.unitsSold,
			revenue: Number(p.revenue),
			cost: Number(p.cost),
			costEstimated: p.costEstimated,
			margin: Number(p.margin)
		}))
	};

	return { report, from, to, dailyBreakdown };
};
