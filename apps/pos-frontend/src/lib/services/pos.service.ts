import { api, type FetchOptions } from './api';

export interface PosProduct {
	id: string;
	name: string;
	sku: string;
	barcode: string | null;
	unitLabel: string;
	stock: number;
	price: string | number | null;
}

export interface CashSession {
	id: string;
	userId: string;
	channel: 'LOCAL' | 'DISTRIBUIDORA';
	status: 'OPEN' | 'CLOSED';
	openingCash: string | number;
	closingCash: string | number | null;
	openedAt: string;
	closedAt: string | null;
}

export interface PosSaleItem {
	productId: string;
	quantity: number;
}

export interface PosPayment {
	method: 'CASH' | 'CARD';
	amount: number;
}

export const posService = {
	async searchProducts(query: string, options?: FetchOptions): Promise<PosProduct[]> {
		return api.get<PosProduct[]>(`/pos/products?q=${encodeURIComponent(query)}`, options);
	},

	async openCashSession(
		data: { openingCash: number; channel: 'LOCAL' | 'DISTRIBUIDORA' },
		options?: FetchOptions
	): Promise<CashSession> {
		return api.post<CashSession>('/cash-sessions/open', data, options);
	},

	async closeCashSession(data: { closingCash: number }, options?: FetchOptions): Promise<CashSession> {
		return api.post<CashSession>('/cash-sessions/close', data, options);
	},

	async getActiveSession(options?: FetchOptions): Promise<CashSession | null> {
		return api.get<CashSession | null>('/cash-sessions/active', options);
	},

	async createSale(
		data: { items: PosSaleItem[]; payments: PosPayment[]; emitInvoice?: boolean },
		options?: FetchOptions
	): Promise<unknown> {
		return api.post('/pos/sales', data, options);
	}
};
