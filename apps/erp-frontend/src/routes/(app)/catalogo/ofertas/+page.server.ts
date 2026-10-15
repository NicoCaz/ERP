import { offersService } from '$lib/server/offers';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	return { offers: await offersService.getOffers(true) };
};

export const actions: Actions = {
	toggleActive: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id') as string;
		const isActive = data.get('isActive') === 'true';
		await offersService.setOfferActive(id, !isActive);
	},
	delete: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id') as string;
		await offersService.deleteOffer(id);
	}
};
