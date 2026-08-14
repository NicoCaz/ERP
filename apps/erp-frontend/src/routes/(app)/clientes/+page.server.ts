import { clientService } from '$lib/server/clients';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const { data: clients } = await clientService.findAll({});
		return {
			clients
		};
	} catch (e) {
		console.error("Error cargando clientes:", e);
		return {
			clients: []
		};
	}
};
