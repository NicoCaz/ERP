import { offersService } from '$lib/server/offers';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	try {
		const offers = await offersService.getOffers(true);
		return { offers };
	} catch (e) {
		console.error('Error cargando ofertas:', e);
		return { offers: [] };
	}
};

export const actions: Actions = {
	toggleActive: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id') as string;
		const isActive = data.get('isActive') === 'true';
		await offersService.setOfferActive(id, !isActive);
	}
};
