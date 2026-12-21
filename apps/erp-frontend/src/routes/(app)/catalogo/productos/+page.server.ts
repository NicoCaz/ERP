import { catalogService, getWholesaleShareKey } from '$lib/server/catalog';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);
	const { data: products, total } = await catalogService.getProducts({ search: q || undefined, page, limit, order, desc });
	const wholesaleKey = getWholesaleShareKey();
	return { products, total, limit, wholesaleKey };
};
