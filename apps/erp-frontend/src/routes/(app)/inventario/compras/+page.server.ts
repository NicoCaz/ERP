import { error } from '@sveltejs/kit';
import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const from = url.searchParams.get('from') || todayInArgentina(new Date(Date.now() - 30 * 24 * 60 * 60 * 1000));
	const to = url.searchParams.get('to') || todayInArgentina();
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	const { page, limit, q } = listParams(url);
	const { data: purchases, total, amount } = await inventoryService.findPurchases({ from, to, search: q, page, limit });
	return { purchases, total, amount, from, to, limit, saved: url.searchParams.has('guardada') };
};
