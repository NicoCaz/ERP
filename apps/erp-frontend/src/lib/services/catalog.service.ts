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
	barcode?: string | null;
	imageUrl?: string | null;
	unitLabel: string;
	categoryId: string;
	category?: Category;
	minStock: number;
	isStockManaged: boolean;
	isActive: boolean;
	prices?: { priceTierId: string; price: string | number }[];
	inventory?: {
		id: string;
		productId: string;
		quantity: number;
		avgCost: string | number;
		version: number;
	};
}

export const catalogService = {
	async getPriceTiers(options?: FetchOptions): Promise<PriceTier[]> {
		return api.get<PriceTier[]>('/price-tiers', options);
	},

	async getCategories(options?: FetchOptions): Promise<Category[]> {
		return api.get<Category[]>('/categories', options);
	},

	async createCategory(data: Partial<Category>, options?: FetchOptions): Promise<Category> {
		return api.post<Category>('/categories', data, options);
	},

	async deleteCategory(id: string, options?: FetchOptions): Promise<void> {
		return api.delete<void>(`/categories/${id}`, options);
	},

	async getProducts(options?: FetchOptions): Promise<Product[]> {
		const res = await api.get<{ data: Product[] }>('/products', options);
		return res.data;
	},

	async getProductById(id: string, options?: FetchOptions): Promise<Product & { prices: any[] }> {
		return api.get<Product & { prices: any[] }>(`/products/${id}`, options);
	},

	async createProduct(data: Partial<Product>, options?: FetchOptions): Promise<Product> {
		return api.post<Product>('/products', data, options);
	},

	async updateProduct(id: string, data: Partial<Product>, options?: FetchOptions): Promise<Product> {
		return api.patch<Product>(`/products/${id}`, data, options);
	},

	async setProductPrice(productId: string, data: { priceTierId: string; price: number }, options?: FetchOptions): Promise<any> {
		return api.put(`/products/${productId}/prices`, data, options);
	}
};
