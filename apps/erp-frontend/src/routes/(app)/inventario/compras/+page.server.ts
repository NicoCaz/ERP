import { error } from '@sveltejs/kit';
import { catalogService } from '$lib/server/catalog';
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

	const [result, options, stockLevels, categories] = await Promise.all([
		inventoryService.findMovements({ type: 'PURCHASE', from, to, search: q, order, desc, page, limit }),
		catalogService.getProductOptions(),
		inventoryService.getStockLevels(),
		catalogService.getCategories()
	]);

	// The scan modal projects WAC from `inventory`; everything else stays out of the payload.
	const stock = new Map(stockLevels.map((s) => [s.productId, s]));
	const products = options.map((p) => ({ ...p, inventory: stock.get(p.id) ?? null }));

	const purchases = result.data.map((m) => {
		const unitCost = m.unitCost ? Number(m.unitCost) : 0;
		return {
			id: m.id,
			createdAt: m.createdAt,
			productName: m.productName ?? '',
			productSku: m.productSku ?? '',
			barcode: m.productBarcode ?? undefined,
			quantity: m.quantity,
			unitCost,
			subtotal: unitCost * m.quantity,
			username: m.username ?? '',
			reference: m.reference ?? '',
			receiptId: m.receiptId
		};
	});

	return { purchases, products, categories, total: result.total, from, to, limit };
};
