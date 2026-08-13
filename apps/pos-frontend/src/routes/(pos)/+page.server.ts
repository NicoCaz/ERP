import { posService } from '$lib/services/pos.service';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const [session, settings] = await Promise.all([
		posService.getActiveSession(options).catch(() => null),
		posService.getSettings(options).catch(() => ({
			businessName: 'Sede de Bebidas',
			address: null,
			phone: null,
			ticketFooter: null,
		})),
	]);

	return { session, settings };
};
