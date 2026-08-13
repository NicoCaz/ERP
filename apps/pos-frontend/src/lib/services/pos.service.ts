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

export interface SessionSummary {
	sessionId: string;
	openedAt: string;
	openingCash: number;
	salesCount: number;
	salesTotal: number;
	totalCash: number;
	totalCard: number;
	expectedCash: number;
}

export interface PosSaleItem {
	productId: string;
	quantity: number;
}

export interface PosPayment {
	method: 'CASH' | 'CARD';
	amount: number;
}

export interface SaleResponseItem {
	id: string;
	productId: string;
	quantity: number;
	unitPrice: string | number;
	subtotal: string | number;
	product: { name: string; sku: string; barcode: string | null };
}

export interface SaleResponsePayment {
	id: string;
	method: 'CASH' | 'CARD' | 'TRANSFER' | 'ACCOUNT';
	amount: string | number;
}

export interface SaleResponse {
	id: string;
	orderNumber: number;
	total: string | number;
	channel: string;
	status: string;
	createdAt: string;
	items: SaleResponseItem[];
	payments: SaleResponsePayment[];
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

	async closeCashSession(
		data: { closingCash: number },
		options?: FetchOptions
	): Promise<CashSession> {
		return api.post<CashSession>('/cash-sessions/close', data, options);
	},

	async getActiveSession(options?: FetchOptions): Promise<CashSession | null> {
		return api.get<CashSession | null>('/cash-sessions/active', options);
	},

	async getSessionSummary(options?: FetchOptions): Promise<SessionSummary | null> {
		return api.get<SessionSummary | null>('/cash-sessions/summary', options);
	},

	async createSale(
		data: { items: PosSaleItem[]; payments: PosPayment[]; emitInvoice?: boolean },
		options?: FetchOptions
	): Promise<SaleResponse> {
		return api.post<SaleResponse>('/pos/sales', data, options);
	}
};
