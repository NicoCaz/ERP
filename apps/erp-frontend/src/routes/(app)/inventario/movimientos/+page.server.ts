import { error } from '@sveltejs/kit';
import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const from = url.searchParams.get('from') || todayInArgentina(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));
	const to = url.searchParams.get('to') || todayInArgentina();
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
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
