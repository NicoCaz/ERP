import { api, type FetchOptions } from './api';

export interface Client {
	id: string;
	name: string;
	businessName?: string;
	cuit?: string;
	phone?: string;
	email?: string;
	address?: string;
	priceTierId: string;
	creditLimit: string | number;
	unlimitedCredit: boolean;
	isActive: boolean;
	balance?: string | number;
	createdAt: string;
}

export interface ClientLedger {
	balance: number | string;
	creditLimit: number | string;
	unlimitedCredit: boolean;
	creditAvailable: number | string | null;
}

export const clientService = {
	async findAll(params?: { active?: boolean }, options?: FetchOptions): Promise<Client[]> {
		const query = new URLSearchParams();
		if (params?.active !== undefined) query.append('active', String(params.active));
		
		const res = await api.get<{ data: Client[] }>(`/clients?${query.toString()}`, options);
		return res.data;
	},

	async findById(id: string, options?: FetchOptions): Promise<Client> {
		return api.get<Client>(`/clients/${id}`, options);
	},

	async getLedger(id: string, options?: FetchOptions): Promise<ClientLedger> {
		return api.get<ClientLedger>(`/clients/${id}/account`, options);
	},

	async create(data: Partial<Client>, options?: FetchOptions): Promise<Client> {
		return api.post<Client>('/clients', data, options);
	},

	async update(id: string, data: Partial<Client>, options?: FetchOptions): Promise<Client> {
		return api.patch<Client>(`/clients/${id}`, data, options);
	},

	async registerPayment(id: string, amount: number, description?: string, options?: FetchOptions): Promise<any> {
		return api.post<any>(`/clients/${id}/account/payment`, { amount, description }, options);
	}
};
