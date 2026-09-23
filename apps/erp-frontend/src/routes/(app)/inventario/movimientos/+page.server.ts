import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const { page, limit } = listParams(url);

	const result = await inventoryService.findMovements({ from, to, page, limit });
	const movements = result.data.map((m) => ({
		id: m.id,
		createdAt: m.createdAt,
		productName: m.product?.name ?? '',
		productSku: m.product?.sku ?? '',
		type: m.type,
		quantity: m.quantity,
		unitCost: m.unitCost ? Number(m.unitCost) : null,
		username: m.user?.username ?? '',
		reference: m.reference ?? ''
	}));
	return { movements, total: result.total, from, to, limit };
};
