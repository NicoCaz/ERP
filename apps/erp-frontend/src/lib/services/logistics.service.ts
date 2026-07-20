import { api, type FetchOptions } from './api';

export interface Driver {
	id: string;
	name: string;
	phone?: string;
	isActive: boolean;
}

export interface CreateDriverDto {
	name: string;
	phone?: string;
}

export interface UpdateDriverDto {
	name?: string;
	phone?: string;
	isActive?: boolean;
}

export interface DeliveryRoute {
	id: string;
	date: string;
	driverId: string;
	driver: Driver;
	vehiclePlate?: string;
	status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
	notes?: string;
	orders?: any[];
	createdAt: string;
}

export interface CreateDeliveryRouteDto {
	date: string; // ISO-8601 date string
	driverId: string;
	vehiclePlate?: string;
	notes?: string;
}

export interface UpdateRouteStatusDto {
	status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
}

export interface AssignOrdersDto {
	orderIds: string[];
}

export const logisticsService = {
	// Drivers (Repartidores)
	async getDrivers(activeOnly?: boolean, options?: FetchOptions): Promise<Driver[]> {
		const query = activeOnly !== undefined ? `?active=${activeOnly}` : '';
		return api.get<Driver[]>(`/drivers${query}`, options);
	},

	async createDriver(data: CreateDriverDto, options?: FetchOptions): Promise<Driver> {
		return api.post<Driver>('/drivers', data, options);
	},

	async updateDriver(id: string, data: UpdateDriverDto, options?: FetchOptions): Promise<Driver> {
		return api.patch<Driver>(`/drivers/${id}`, data, options);
	},

	// Hojas de Ruta
	async getRoutes(options?: FetchOptions): Promise<DeliveryRoute[]> {
		const res = await api.get<{ data: DeliveryRoute[]; total: number }>('/delivery-routes', options);
		return res.data;
	},

	async getRouteById(id: string, options?: FetchOptions): Promise<DeliveryRoute> {
		return api.get<DeliveryRoute>(`/delivery-routes/${id}`, options);
	},

	async createRoute(data: CreateDeliveryRouteDto, options?: FetchOptions): Promise<DeliveryRoute> {
		return api.post<DeliveryRoute>('/delivery-routes', data, options);
	},

	async updateRouteStatus(id: string, status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED', options?: FetchOptions): Promise<DeliveryRoute> {
		return api.patch<DeliveryRoute>(`/delivery-routes/${id}/status`, { status }, options);
	},

	async assignOrdersToRoute(id: string, orderIds: string[], options?: FetchOptions): Promise<DeliveryRoute> {
		return api.post<DeliveryRoute>(`/delivery-routes/${id}/orders`, { orderIds }, options);
	},

	async removeOrderFromRoute(id: string, orderId: string, options?: FetchOptions): Promise<void> {
		return api.delete<void>(`/delivery-routes/${id}/orders/${orderId}`, options);
	}
};
