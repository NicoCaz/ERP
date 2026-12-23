import type { ContainerBalance } from '../deudores';
import type { DebtPaymentMethod } from '../pos-debt';
import { cajaApi } from './api';
import type { VariableSku } from '../pos-sale-lines';

type Channel = 'LOCAL' | 'DISTRIBUIDORA';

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
	/** Lista Mayorista; null si el producto no tiene (se cobra `price` y la caja avisa). */
	wholesalePrice: string | number | null;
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

export interface CreatedCashMovement extends CashMovement {
	expectedCashBefore: number;
	expectedCashAfter: number;
	registeredBy?: string | null;
}

export interface SessionSummary {
	sessionId: string;
	openedAt: string;
	openingCash: number;
	salesCount: number;
	salesTotal: number;
	minoristaCount?: number;
	minoristaTotal?: number;
	mayoristaCount?: number;
	mayoristaTotal?: number;
	totalCash: number;
	totalCard: number;
	totalQr: number;
	totalTransfer: number;
	totalAccount: number;
	/** Solo efectivo; los cobros de deuda con QR van en totalDebtQr y no suman al cajón. */
	totalDebtCollected: number;
	totalDebtQr: number;
	containerMovements: ContainerBalance[];
	totalWithdrawn: number;
	movements: CashMovement[];
	employees?: string[];
	expectedCash: number;
}

export interface PosSaleItem {
	productId?: string;
	variableSku?: VariableSku;
	unitSurcharge?: number;
	surchargeReason?: string;
	quantity: number;
	description?: string;
	unitPrice?: number;
	wholesale?: boolean;
}

export interface PosPayment {
	method: 'CASH' | 'CARD' | 'QR' | 'ACCOUNT';
	amount: number;
}

export type DebtClient = { id: string; name: string; balance: number };

export interface SaleResponseItem {
	id: string;
	productId: string;
	quantity: number;
	listPrice?: string | number;
	unitSurcharge?: string | number | null;
	surchargeReason?: string | null;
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
	client?: { name: string } | null;
	orderNumber: number;
	total: string | number;
	channel: string;
	status: string;
	createdAt: string;
	items: SaleResponseItem[];
	payments: SaleResponsePayment[];
	invoice?: SaleResponseDocument;
}

export const posService = {
	searchProducts: (query: string) => cajaApi<PosProduct[]>(`/pos/products?q=${encodeURIComponent(query)}`),

	searchDebts: (query: string) => cajaApi<DebtClient[]>(`/pos/debts?q=${encodeURIComponent(query)}`),

	collectDebt: (data: {
		clientId: string;
		amount: number;
		cajaNumber: number;
		sessionId: string;
		clientRequestId: string;
		method: DebtPaymentMethod;
	}) => cajaApi<{ balance: number }>('/pos/debts', data),

	closeCashSession: (data: { closingCash: number; channel: Channel; cajaNumber?: number; sessionId?: string; expectedCash?: number }) => cajaApi('/cash-sessions/close', data),

	getSessionSummary: (channel: Channel, cajaNumber: number = 1) =>
		cajaApi<SessionSummary | null>(`/cash-sessions/summary?channel=${channel}&caja=${cajaNumber}`),

	getSessionSales: (channel: Channel = 'LOCAL', sessionId?: string, cajaNumber: number = 1) =>
		cajaApi<SaleResponse[]>(`/pos/sales?channel=${channel}&caja=${cajaNumber}`),

	createCashMovement: (data: {
		sessionId?: string;
		channel: Channel;
		type: CashMovementType;
		amount: number;
		description?: string;
		payee?: string;
		cajaNumber?: number;
		submitKey?: string;
	}) => cajaApi<CreatedCashMovement>('/cash-sessions/movements', data),

	cancelCashMovement: (id: string) => cajaApi<CashMovement>(`/cash-sessions/movements/${id}/cancel`, {}),

	createSale: (data: {
		clientId?: string;
		items: PosSaleItem[];
		payments: PosPayment[];
		emitInvoice?: boolean;
		cardSurchargePercent?: number;
		wholesale?: boolean;
		split?: boolean;
		cajaNumber?: number;
		clientRequestId?: string;
	}) => cajaApi<SaleResponse>('/pos/sales', data)
};
