import { orderService } from '$lib/server/orders';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit } = listParams(url);
	const { data: orders, total } = await orderService.findAll({ search: q || undefined, page, limit });
	return { orders, total, limit };
};
