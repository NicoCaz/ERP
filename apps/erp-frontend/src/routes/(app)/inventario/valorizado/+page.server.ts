import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { page, limit, q, order } = listParams(url);
	// Default column (stock value) is highest first: a missing `?sort=` means desc.
	const desc = order ? url.searchParams.get('sort') === 'desc' : url.searchParams.get('sort') !== 'asc';
	const res = await inventoryService.getValuedInventory({ page, limit, search: q, order, desc });
	const items = res.data.map((row) => ({
		productName: row.productName,
		productSku: row.productSku,
		stock: row.stock,
		avgCost: Number(row.avgCost),
		costEstimated: row.costEstimated,
		stockValue: Number(row.stockValue),
		salePrice: Number(row.salePrice),
		saleValue: Number(row.saleValue)
	}));
	// Global totals come from SQL over every product, not from the loaded page.
	return {
		items,
		total: res.total,
		limit,
		q,
		totalCostValue: Number(res.totalCostValue),
		totalSaleValue: Number(res.totalSaleValue)
	};
};
