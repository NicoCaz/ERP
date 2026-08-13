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
		const items = await api.get<ValuedInventoryItem[]>('/inventory/valued', options);
		return { items };
	} catch (e) {
		console.error('Error cargando inventario valorizado:', e);
		return { items: [] };
	}
};
