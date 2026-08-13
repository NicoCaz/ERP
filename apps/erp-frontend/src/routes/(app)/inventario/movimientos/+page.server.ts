import { api } from '$lib/services/api';
import type { PageServerLoad } from './$types';

export interface InventoryMovement {
	id: string;
	createdAt: string;
	productName: string;
	productSku: string;
	type: string;
	quantity: number;
	unitCost: number;
	username: string;
	reference: string;
}

interface MovementsResponse {
	data: InventoryMovement[];
	total: number;
}

export const load: PageServerLoad = async ({ cookies, fetch, url }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const page = url.searchParams.get('page') || '1';
	const limit = url.searchParams.get('limit') || '50';

	try {
		const result = await api.get<MovementsResponse>(
			`/inventory/movements?from=${from}&to=${to}&page=${page}&limit=${limit}`,
			options
		);
		return { movements: result.data, total: result.total, from, to, page: Number(page), limit: Number(limit) };
	} catch (e) {
		console.error('Error cargando movimientos:', e);
		return { movements: [], total: 0, from, to, page: Number(page), limit: Number(limit) };
	}
};
