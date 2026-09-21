import { catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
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
	receiptImage?: string | null;
}

export const load: PageServerLoad = async ({ url }) => {
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const page = url.searchParams.get('page') || '1';
	const limit = url.searchParams.get('limit') || '50';

	try {
		const [result, { data: products }, categories] = await Promise.all([
			inventoryService.findPurchases({
				from,
				to,
				page: Number(page),
				limit: Number(limit)
			}),
			catalogService.getProducts({ limit: 10_000 }).catch(() => ({ data: [] as any[] })),
			catalogService.getCategories().catch(() => [] as any[])
		]);

		const purchases: PurchaseRecord[] = result.data.map((m: any) => ({
			id: m.id,
			createdAt: m.createdAt.toISOString(),
			productName: m.product?.name ?? '',
			productSku: m.product?.sku ?? '',
			barcode: m.product?.barcode ?? undefined,
			quantity: m.quantity,
			unitCost: m.unitCost ? Number(m.unitCost) : 0,
			subtotal: (m.unitCost ? Number(m.unitCost) : 0) * m.quantity,
			username: m.user?.username ?? '',
			reference: m.reference ?? '',
			receiptImage: m.receipt?.imageBase64 ?? null
		}));

		return {
			purchases,
			products: products || [],
			categories: categories || [],
			total: result.total,
			from,
			to,
			page: Number(page),
			limit: Number(limit)
		};
	} catch (e) {
		console.error('Error cargando compras:', e);
		return {
			purchases: [],
			products: [],
			categories: [],
			total: 0,
			from,
			to,
			page: Number(page),
			limit: Number(limit)
		};
	}
};
