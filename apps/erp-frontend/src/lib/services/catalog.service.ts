import { api, type FetchOptions } from './api';

export interface PriceTier {
	id: string;
	name: string;
	isDefault: boolean;
	isActive: boolean;
}

export interface Category {
	id: string;
	name: string;
	parentId?: string;
	isActive: boolean;
}

export interface Product {
	id: string;
	name: string;
	sku: string;
	unitLabel: string;
	categoryId: string;
	category?: Category;
	isActive: boolean;
}

export const catalogService = {
	async getPriceTiers(options?: FetchOptions): Promise<PriceTier[]> {
		return api.get<PriceTier[]>('/price-tiers', options);
	},

	async getCategories(options?: FetchOptions): Promise<Category[]> {
		const res = await api.get<{ data: Category[] }>('/categories', options);
		return res.data;
	},

	async createCategory(data: Partial<Category>, options?: FetchOptions): Promise<Category> {
		return api.post<Category>('/categories', data, options);
	},

	async getProducts(options?: FetchOptions): Promise<Product[]> {
		const res = await api.get<{ data: Product[] }>('/products', options);
		return res.data;
	},

	async createProduct(data: Partial<Product>, options?: FetchOptions): Promise<Product> {
		return api.post<Product>('/products', data, options);
	}
};
