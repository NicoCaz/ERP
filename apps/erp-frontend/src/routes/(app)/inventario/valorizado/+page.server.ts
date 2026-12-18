import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { page, limit } = listParams(url);
	const res = await inventoryService.getValuedInventory({ page, limit });
	const items = res.data.map((row) => ({
		productName: row.productName,
		productSku: row.productSku,
		stock: row.stock,
		avgCost: Number(row.avgCost),
		stockValue: Number(row.stockValue),
		salePrice: Number(row.salePrice),
		saleValue: Number(row.saleValue)
	}));
	// Global totals come from SQL over every product, not from the loaded page.
	return {
		items,
		total: res.total,
		limit,
		totalCostValue: Number(res.totalCostValue),
		totalSaleValue: Number(res.totalSaleValue)
	};
};
