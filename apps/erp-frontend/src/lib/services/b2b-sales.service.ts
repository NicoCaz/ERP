import { cajaApi as api, type FetchOptions } from './api';

export interface B2BProduct {
	id: string;
	name: string;
	sku: string | null;
	barcode: string | null;
	imageUrl: string | null;
	unitLabel: string;
	stock: number;
	price: string | number | null;
}

export interface B2BClient {
	id: string;
	name: string;
	businessName: string | null;
	cuit: string | null;
	balance: string | number;
}

export interface CreateOrderItem {
	productId: string;
	quantity: number;
	unitPrice?: number;
}

export interface CreateOrderPayment {
	method: 'CASH' | 'CARD' | 'TRANSFER' | 'ACCOUNT';
	amount: number;
}

export interface OrderResponseItem {
	id: string;
	productId: string;
	quantity: number;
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
	id: string;
	orderNumber: number;
	total: string | number;
	status: string;
	createdAt: string;
	items: OrderResponseItem[];
	payments: OrderResponsePayment[];
}

export const salesService = {
	async searchB2BProducts(query: string, options?: FetchOptions): Promise<B2BProduct[]> {
		return api.get<B2BProduct[]>(`/orders/products/search?q=${encodeURIComponent(query)}`, options);
	},

	async listClients(options?: FetchOptions): Promise<B2BClient[]> {
		const res = await api.get<{ data: (B2BClient & { cuit: string | null })[] }>(
			'/clients?active=true&limit=200',
			options
		);
		return res.data.filter((c) => c.cuit !== '00000000000');
	},

	async createOrder(
		data: {
			clientId: string;
			items: CreateOrderItem[];
			payments: CreateOrderPayment[];
			status: 'CONFIRMED';
			emitInvoice?: boolean;
		},
		options?: FetchOptions
	): Promise<OrderResponse> {
		return api.post<OrderResponse>('/orders', data, options);
	}
};
