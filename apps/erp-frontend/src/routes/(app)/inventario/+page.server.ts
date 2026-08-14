import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const page = Number(url.searchParams.get('page')) || 1;
	const limit = Number(url.searchParams.get('limit')) || 50;

	try {
		const { data: inventory, total } = await inventoryService.findAll({
			search: q || undefined,
			page,
			limit
		});
		return { inventory, total, page, limit, q };
	} catch (e) {
		console.error("Error cargando inventario:", e);
		return { inventory: [], total: 0, page, limit, q };
	}
};
