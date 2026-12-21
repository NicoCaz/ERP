import { clientService } from '$lib/server/clients';
import { listParams } from '$lib/list-params';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);
	const { data: clients, total } = await clientService.findAll({ search: q || undefined, page, limit, order, desc });
	return { clients, total, limit };
};
