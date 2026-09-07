import { cajaApi as api, type FetchOptions } from './api';

export interface PosProduct {
	id: string;
	name: string;
	sku: string | null;
	barcode: string | null;
	imageUrl: string | null;
	unitLabel: string;
	stock: number;
	minStock: number;
	isLowStock: boolean;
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

export type CashMovementType = 'WITHDRAWAL' | 'SUPPLIER' | 'SALARY';

export interface CashMovement {
	id: string;
	cashSessionId: string;
	type: CashMovementType;
	amount: string | number;
	description: string;
	payee: string | null;
	expenseId: string | null;
	status: 'ACTIVE' | 'CANCELLED';
	createdAt: string;
}

export interface SessionSummary {
	sessionId: string;
	openedAt: string;
	openingCash: number;
	salesCount: number;
	salesTotal: number;
	totalCash: number;
	totalCard: number;
	totalQr: number;
	totalTransfer: number;
	totalAccount: number;
	totalWithdrawn: number;
	movements: CashMovement[];
	expectedCash: number;
}

export interface PosSaleItem {
	productId?: string;
	quantity: number;
	description?: string;
	unitPrice?: number;
}

type PosPaymentMethod = 'CASH' | 'CARD' | 'QR';

export interface PosPayment {
	method: PosPaymentMethod;
	amount: number;
}

export interface SaleResponseItem {
	id: string;
	productId: string;
	quantity: number;
	unitPrice: string | number;
	subtotal: string | number;
	description: string | null;
	product: { name: string; sku: string | null; barcode: string | null };
}

export interface SaleResponsePayment {
	id: string;
	method: 'CASH' | 'CARD' | 'QR' | 'TRANSFER' | 'ACCOUNT';
	amount: string | number;
	surcharge: string | number;
}

/**
 * Comprobante devuelto por el backend cuando la venta lo requirio. `isMock`
 * distingue un CAE simulado de uno real: mientras no haya delegacion de claves,
 * siempre viene en true.
 */
export interface SaleResponseDocument {
	id: string;
	status: 'PENDING' | 'ISSUED' | 'ERROR';
	puntoDeVenta: number;
	numero: number | null;
	cae: string | null;
	caeVto: string | null;
	isMock: boolean;
	arcaErrorMsg: string | null;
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
	invoice?: SaleResponseDocument;
}

export interface TicketSettings {
	businessName: string;
	address: string | null;
	phone: string | null;
	ticketFooter: string | null;
	cardSurchargePercent: string | number;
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
		data: { closingCash: number; channel: 'LOCAL' | 'DISTRIBUIDORA' },
		options?: FetchOptions
	): Promise<CashSession> {
		return api.post<CashSession>('/cash-sessions/close', data, options);
	},

	async getActiveSession(
		channel: 'LOCAL' | 'DISTRIBUIDORA',
		options?: FetchOptions
	): Promise<CashSession | null> {
		return api.get<CashSession | null>(`/cash-sessions/active?channel=${channel}`, options);
	},

	async getSessionSummary(
		channel: 'LOCAL' | 'DISTRIBUIDORA',
		options?: FetchOptions
	): Promise<SessionSummary | null> {
		return api.get<SessionSummary | null>(`/cash-sessions/summary?channel=${channel}`, options);
	},

	async listCashMovements(
		channel: 'LOCAL' | 'DISTRIBUIDORA',
		options?: FetchOptions
	): Promise<{
		movements: CashMovement[];
		employees: string[];
	}> {
		return api.get(`/cash-sessions/movements?channel=${channel}`, options);
	},

	async createCashMovement(
		data: {
			channel: 'LOCAL' | 'DISTRIBUIDORA';
			type: CashMovementType;
			amount: number;
			description?: string;
			payee?: string;
		},
		options?: FetchOptions
	): Promise<CashMovement> {
		return api.post('/cash-sessions/movements', data, options);
	},

	async cancelCashMovement(id: string, options?: FetchOptions): Promise<CashMovement> {
		return api.post(`/cash-sessions/movements/${id}/cancel`, {}, options);
	},

	async createSale(
		data: {
			items: PosSaleItem[];
			payments: PosPayment[];
			emitInvoice?: boolean;
			cardSurchargePercent?: number;
		},
		options?: FetchOptions
	): Promise<SaleResponse> {
		return api.post<SaleResponse>('/pos/sales', data, options);
	},

	async getSettings(options?: FetchOptions): Promise<TicketSettings> {
		return api.get<TicketSettings>('/settings', options);
	}
};
