import { api, type FetchOptions } from './api';

export interface OrderItem {
	id?: string;
	productId: string;
	quantity: number;
	unitPrice?: number;
}

export interface Payment {
	method: 'CASH' | 'CARD' | 'TRANSFER' | 'ACCOUNT';
	amount: number;
}

export interface Order {
	id: string;
	status: 'DRAFT' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED';
	subtotal: number;
	total: number;
	createdAt: string;
	client: {
		id: string;
		name: string;
		businessName?: string;
	};
	payments?: Payment[];
}

export interface CreateOrderDto {
	clientId: string;
	items: OrderItem[];
	payments: Payment[];
	notes?: string;
	status?: string;
}

export const salesService = {
	async getOrders(options?: FetchOptions): Promise<Order[]> {
		const res = await api.get<{ data: Order[] }>('/orders', options);
		return res.data;
	},

	async getOrderById(id: string, options?: FetchOptions): Promise<any> {
		return api.get<any>(`/orders/${id}`, options);
	},

	async createOrder(data: CreateOrderDto, options?: FetchOptions): Promise<Order> {
		return api.post<Order>('/orders', data, options);
	}
};
