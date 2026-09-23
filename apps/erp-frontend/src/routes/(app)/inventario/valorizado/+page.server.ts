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
	return { items };
};
