import type { SaleResponseDocument } from './pos.service';
import { cajaApi } from './api';

export interface B2BProduct {
	id: string;
	name: string;
	sku: string | null;
	barcode: string | null;
	imageUrl: string | null;
	unitLabel: string;
	stock: number;
	price: string | number | null;
	localPrice: string | null;
	wholesalePrice: string | null;
}

export interface CreateOrderItem {
	productId: string;
	quantity: number;
	unitPrice: number;
	wholesale?: boolean;
}

export interface CreateOrderPayment {
	method: 'CASH' | 'CARD' | 'QR' | 'TRANSFER' | 'ACCOUNT';
	amount: number;
}

export interface OrderResponseItem {
	id: string;
	productId: string;
	quantity: number;
	listPrice?: string | number;
	unitPrice: string | number;
	subtotal: string | number;
	product?: { name: string; sku: string | null };
}

export interface OrderResponsePayment {
	id: string;
	method: string;
	amount: string | number;
}

export interface OrderResponse {
	invoice?: SaleResponseDocument;
	id: string;
	orderNumber: number;
	total: string | number;
	status: string;
	createdAt: string;
	items: OrderResponseItem[];
	payments: OrderResponsePayment[];
}

export const salesService = {
	searchB2BProducts: (query: string) =>
		cajaApi<B2BProduct[]>(`/orders/products/search?q=${encodeURIComponent(query)}`),

	createOrder: (data: {
		clientId: string;
		items: CreateOrderItem[];
		payments: CreateOrderPayment[];
		status: 'CONFIRMED';
		emitInvoice?: boolean;
		clientRequestId?: string;
	}) => cajaApi<OrderResponse>('/orders', data)
};
