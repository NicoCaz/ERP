import { orderService } from '$lib/server/orders';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit } = listParams(url);
	const source = (url.searchParams.get('source') ?? 'ALL') as
		| 'ALL'
		| 'LOCAL'
		| 'CAJA_1'
		| 'CAJA_2'
		| 'CAJA_3'
		| 'DISTRIBUIDORA'
		| 'BO';
	const tier = (url.searchParams.get('tier') ?? 'ALL') as 'ALL' | 'MINORISTA' | 'MAYORISTA';

	const { data: orders, total } = await orderService.findAll({
		search: q || undefined,
		page,
		limit,
		source,
		tier
	});
	return { orders, total, limit, source, tier };
};
