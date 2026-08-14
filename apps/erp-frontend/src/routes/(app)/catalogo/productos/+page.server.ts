import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const { data: products } = await catalogService.getProducts();
		return {
			products
		};
	} catch (e) {
		console.error("Error cargando productos:", e);
		return {
			products: []
		};
	}
};
