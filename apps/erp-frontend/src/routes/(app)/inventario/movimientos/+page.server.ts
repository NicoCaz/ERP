import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad } from './$types';

export interface InventoryMovement {
	id: string;
	createdAt: string;
	productName: string;
	productSku: string;
	type: string;
	quantity: number;
	unitCost: number | null;
	username: string;
	reference: string;
}

export const load: PageServerLoad = async ({ url }) => {
	const now = new Date();
	const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);

	const from = url.searchParams.get('from') || thirtyDaysAgo.toISOString().split('T')[0];
	const to = url.searchParams.get('to') || now.toISOString().split('T')[0];
	const page = url.searchParams.get('page') || '1';
	const limit = url.searchParams.get('limit') || '50';

	try {
		const result = await inventoryService.findMovements({
			from,
			to,
			page: Number(page),
			limit: Number(limit)
		});
		const movements: InventoryMovement[] = result.data.map((m) => ({
			id: m.id,
			createdAt: m.createdAt.toISOString(),
			productName: m.product?.name ?? '',
			productSku: m.product?.sku ?? '',
			type: m.type,
			quantity: m.quantity,
			unitCost: m.unitCost ? Number(m.unitCost) : null,
			username: m.user?.username ?? '',
			reference: m.reference ?? ''
		}));
		return { movements, total: result.total, from, to, page: Number(page), limit: Number(limit) };
	} catch (e) {
		console.error('Error cargando movimientos:', e);
		return { movements: [], total: 0, from, to, page: Number(page), limit: Number(limit) };
	}
};
