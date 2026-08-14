import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const { data: inventory } = await inventoryService.findAll({});
		return {
			inventory
		};
	} catch (e) {
		console.error("Error cargando inventario:", e);
		return {
			inventory: []
		};
	}
};
