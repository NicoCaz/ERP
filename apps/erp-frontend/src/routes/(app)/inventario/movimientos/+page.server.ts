import { error } from '@sveltejs/kit';
import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const from = url.searchParams.get('from') || todayInArgentina(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));
	const to = url.searchParams.get('to') || todayInArgentina();
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	const { page, limit, q, order } = listParams(url);
	// Default column (date) is newest first: a missing `?sort=` means desc.
	const desc = order ? url.searchParams.get('sort') === 'desc' : url.searchParams.get('sort') !== 'asc';

	const result = await inventoryService.findMovements({ from, to, search: q, order, desc, page, limit });
	const movements = result.data.map((m) => ({
		id: m.id,
		createdAt: m.createdAt,
		productName: m.productName ?? '',
		productSku: m.productSku ?? '',
		type: m.type,
		quantity: m.quantity,
		unitCost: m.unitCost ? Number(m.unitCost) : null,
		username: m.username ?? '',
		reference: m.reference ?? ''
	}));
	return { movements, total: result.total, from, to, limit };
};
