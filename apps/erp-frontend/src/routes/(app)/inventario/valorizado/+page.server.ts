import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const res = await inventoryService.getValuedInventory({ limit: 500 });
	const items = res.data.map((row) => ({
		productName: row.productName,
		productSku: row.productSku,
		stock: row.stock,
		avgCost: Number(row.avgCost),
		stockValue: Number(row.stockValue),
		salePrice: Number(row.salePrice),
		saleValue: Number(row.saleValue)
	}));
	// Global totals come from SQL over every product, not from the 500 loaded rows.
	return {
		items,
		total: res.total,
		totalCostValue: Number(res.totalCostValue),
		totalSaleValue: Number(res.totalSaleValue)
	};
};
