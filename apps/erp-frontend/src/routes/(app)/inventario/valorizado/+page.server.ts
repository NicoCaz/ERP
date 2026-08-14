import { api } from '$lib/services/api';
import type { PageServerLoad } from './$types';

export interface ValuedInventoryItem {
	productName: string;
	productSku: string;
	stock: number;
	avgCost: number;
	stockValue: number;
	salePrice: number;
	saleValue: number;
}

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const res = await api.get<{ data: any[] }>('/inventory/valued?limit=500', options);
		const items: ValuedInventoryItem[] = res.data.map((row) => ({
			productName: row.productName,
			productSku: row.productSku,
			stock: row.stock,
			avgCost: Number(row.avgCost),
			stockValue: Number(row.stockValue),
			salePrice: Number(row.salePrice),
			saleValue: Number(row.saleValue),
		}));
		return { items };
	} catch (e) {
		console.error('Error cargando inventario valorizado:', e);
		return { items: [] };
	}
};
