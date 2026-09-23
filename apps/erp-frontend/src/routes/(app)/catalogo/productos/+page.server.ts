import { catalogService } from '$lib/server/catalog';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit } = listParams(url);
	const { data: products, total } = await catalogService.getProducts({ search: q || undefined, page, limit });
	return { products, total, limit };
};
