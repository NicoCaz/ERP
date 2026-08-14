import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const page = Number(url.searchParams.get('page')) || 1;
	const limit = Number(url.searchParams.get('limit')) || 50;

	try {
		const { data: products, total } = await catalogService.getProducts({
			search: q || undefined,
			page,
			limit
		});
		return { products, total, page, limit, q };
	} catch (e) {
		console.error("Error cargando productos:", e);
		return { products: [], total: 0, page, limit, q };
	}
};
