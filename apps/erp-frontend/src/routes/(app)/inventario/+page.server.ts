import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);
	const { data: inventory, total } = await inventoryService.findAll({ search: q || undefined, page, limit, order, desc });
	return { inventory, total, limit };
};
