import { api, type FetchOptions } from './api';

export interface InventoryItem {
	id: string;
	productId: string;
	quantity: number;
	avgCost: string | number;
	version: number;
	product: {
		id: string;
		name: string;
		sku: string;
		unitLabel: string;
		minStock?: number;
		imageUrl?: string;
	};
}

export interface AdjustStockDto {
	productId: string;
	quantity: number;
	reference: string;
}

export interface PurchaseItemDto {
	productId: string;
	quantity: number;
	unitCost: number;
}

export interface PurchaseStockDto {
	items: PurchaseItemDto[];
	reference?: string;
}

export const inventoryService = {
	async findAll(options?: FetchOptions): Promise<InventoryItem[]> {
		// En la API el endpoint GET /inventory devuelve la lista paginada { data, meta }
		// Mapeamos a un array para simplificar en esta iteración.
		const response = await api.get<{ data: InventoryItem[] }>('/inventory', options);
		return response.data;
	},

	async adjustStock(data: AdjustStockDto, options?: FetchOptions): Promise<any> {
		return api.post('/inventory/adjust', data, options);
	},

	async setAvgCost(productId: string, data: { avgCost: number; reason: string }, options?: FetchOptions): Promise<any> {
		return api.patch(`/inventory/products/${productId}/cost`, data, options);
	},

	async purchaseStock(data: PurchaseStockDto, options?: FetchOptions): Promise<any> {
		return api.post('/inventory/purchase', data, options);
	}
};
