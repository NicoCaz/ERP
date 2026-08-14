import { api } from '$lib/services/api';
import type { PageServerLoad } from './$types';

export interface PurchaseRecord {
	id: string;
	createdAt: string;
	productName: string;
	productSku: string;
	barcode?: string;
	quantity: number;
	unitCost: number;
	subtotal: number;
	username: string;
	reference: string;
}

interface PurchasesResponse {
	data: Array<{
		id: string;
		createdAt: string;
		product?: { name: string; sku: string; barcode?: string | null };
		quantity: number;
		unitCost: number | null;
		user?: { username: string } | null;
		reference: string | null;
	}>;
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
		const result = await api.get<PurchasesResponse>(
			`/inventory/purchases?from=${from}&to=${to}&page=${page}&limit=${limit}`,
			options
		);
		const purchases: PurchaseRecord[] = result.data.map((m) => ({
			id: m.id,
			createdAt: m.createdAt,
			productName: m.product?.name ?? '',
			productSku: m.product?.sku ?? '',
			barcode: m.product?.barcode ?? undefined,
			quantity: m.quantity,
			unitCost: m.unitCost ?? 0,
			subtotal: (m.unitCost ?? 0) * m.quantity,
			username: m.user?.username ?? '',
			reference: m.reference ?? '',
		}));
		return { purchases, total: result.total, from, to, page: Number(page), limit: Number(limit) };
	} catch (e) {
		console.error('Error cargando compras:', e);
		return { purchases: [], total: 0, from, to, page: Number(page), limit: Number(limit) };
	}
};
