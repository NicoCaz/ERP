import { catalogService } from '$lib/services/catalog.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const products = await catalogService.getProducts(options);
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
