import { api, type FetchOptions } from './api';

export type ExpenseCategory = 'FUEL' | 'UTILITIES' | 'RENT' | 'SALARIES' | 'MAINTENANCE' | 'OTHER';
export type ExpenseStatus = 'ACTIVE' | 'CANCELLED';

export interface Expense {
	id: string;
	category: ExpenseCategory;
	amount: string | number;
	description: string;
	status: ExpenseStatus;
	date: string;
	createdAt: string;
}

export const expenseService = {
	async findAll(
		params?: { category?: string; status?: string; from?: string; to?: string },
		options?: FetchOptions
	): Promise<{ data: Expense[]; total: number }> {
		const query = new URLSearchParams();
		if (params?.category) query.append('category', params.category);
		if (params?.status) query.append('status', params.status);
		if (params?.from) query.append('from', params.from);
		if (params?.to) query.append('to', params.to);
		return api.get<{ data: Expense[]; total: number }>(`/expenses?${query.toString()}`, options);
	},

	async create(
		data: { category: ExpenseCategory; amount: number; description: string; date?: string },
		options?: FetchOptions
	): Promise<Expense> {
		return api.post<Expense>('/expenses', data, options);
	},

	async cancel(id: string, options?: FetchOptions): Promise<Expense> {
		return api.post<Expense>(`/expenses/${id}/cancel`, {}, options);
	}
};
