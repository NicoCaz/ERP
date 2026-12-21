import { error } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import { listParams } from '$lib/list-params';
import { isIsoDate } from '$lib/pos-invoicing';
import type { PageServerLoad } from './$types';

const STATUSES = ['QUOTE', 'PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED'] as const;

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);
	const source = (url.searchParams.get('source') ?? 'ALL') as
		| 'ALL'
		| 'LOCAL'
		| 'CAJA_1'
		| 'CAJA_2'
		| 'CAJA_3'
		| 'DISTRIBUIDORA'
		| 'BO';
	const tier = (url.searchParams.get('tier') ?? 'ALL') as 'ALL' | 'MINORISTA' | 'MAYORISTA';
	const rawStatus = url.searchParams.get('status');
	const status = STATUSES.find((s) => s === rawStatus);
	const from = url.searchParams.get('from') || '';
	const to = url.searchParams.get('to') || '';
	if ((from && !isIsoDate(from)) || (to && !isIsoDate(to))) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	if (from && to && to < from) error(400, 'La fecha "hasta" es anterior a "desde".');

	const { data: orders, total } = await orderService.findAll({
		search: q || undefined,
		page,
		limit,
		source,
		tier,
		status,
		from: from || undefined,
		to: to || undefined,
		order,
		// The default column (date) is newest-first unless `?sort=asc`.
		desc: order ? desc : url.searchParams.get('sort') !== 'asc'
	});
	return { orders, total, limit, source, tier, status: status ?? 'ALL', from, to };
};
