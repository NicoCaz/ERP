import { clientService } from '$lib/server/clients';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const q = url.searchParams.get('q')?.trim() ?? '';
	const page = Number(url.searchParams.get('page')) || 1;
	const limit = Number(url.searchParams.get('limit')) || 50;

	try {
		const { data: clients, total } = await clientService.findAll({
			search: q || undefined,
			page,
			limit
		});
		return { clients, total, page, limit, q };
	} catch (e) {
		console.error("Error cargando clientes:", e);
		return { clients: [], total: 0, page, limit, q };
	}
};
