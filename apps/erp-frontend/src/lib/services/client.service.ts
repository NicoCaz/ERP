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
	createdAt: string;
}

export interface ClientLedger {
	clientId: string;
	currentBalance: number;
	creditLimit: number;
	unlimitedCredit: boolean;
	availableCredit: number | null;
}

export const clientService = {
	async findAll(params?: { active?: boolean }, options?: FetchOptions): Promise<Client[]> {
		const query = new URLSearchParams();
		if (params?.active !== undefined) query.append('active', String(params.active));
		
		return api.get<Client[]>(`/clients?${query.toString()}`, options);
	},

	async findById(id: string, options?: FetchOptions): Promise<Client> {
		return api.get<Client>(`/clients/${id}`, options);
	},

	async getLedger(id: string, options?: FetchOptions): Promise<ClientLedger> {
		return api.get<ClientLedger>(`/clients/${id}/ledger`, options);
	},

	async create(data: Partial<Client>, options?: FetchOptions): Promise<Client> {
		return api.post<Client>('/clients', data, options);
	},

	async update(id: string, data: Partial<Client>, options?: FetchOptions): Promise<Client> {
		return api.patch<Client>(`/clients/${id}`, data, options);
	}
};
