import { clientService, type Client } from '$lib/services/client.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const clients = await clientService.findAll({}, options);
		return {
			clients
		};
	} catch (e) {
		console.error("Error cargando clientes:", e);
		return {
			clients: [] as Client[]
		};
	}
};
