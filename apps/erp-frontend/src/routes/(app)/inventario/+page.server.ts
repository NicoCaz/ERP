import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);
	const state = url.searchParams.get('estado') ?? '';
	const { data: inventory, total, counts } = await inventoryService.findAll({ search: q || undefined, state, page, limit, order, desc });
	return { inventory, total, counts, state, limit };
};
