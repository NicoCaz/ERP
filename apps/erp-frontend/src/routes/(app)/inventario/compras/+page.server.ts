import { catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const { page, limit } = listParams(url);

	const [result, { data: products }, categories] = await Promise.all([
		inventoryService.findPurchases({ from, to, page, limit }),
		catalogService.getProducts({ limit: 10_000 }),
		catalogService.getCategories()
	]);

	const purchases = result.data.map((m) => {
		const unitCost = m.unitCost ? Number(m.unitCost) : 0;
		return {
			id: m.id,
			createdAt: m.createdAt,
			productName: m.product?.name ?? '',
			productSku: m.product?.sku ?? '',
			barcode: m.product?.barcode ?? undefined,
			quantity: m.quantity,
			unitCost,
			subtotal: unitCost * m.quantity,
			username: m.user?.username ?? '',
			reference: m.reference ?? '',
			receiptImage: m.receipt?.imageBase64 ?? null
		};
	});

	return { purchases, products, categories, total: result.total, from, to, limit };
};
