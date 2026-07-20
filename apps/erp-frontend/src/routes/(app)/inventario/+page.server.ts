import { inventoryService } from '$lib/services/inventory.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const inventory = await inventoryService.findAll(options);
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
