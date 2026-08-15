import { cashSessionService } from '$lib/server/cash-session';
import { settingsService } from '$lib/server/settings';
import { offersService } from '$lib/server/offers';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const userId = locals.user!.id;

	const [session, settings, offers] = await Promise.all([
		cashSessionService.getActive(userId, 'LOCAL').catch(() => null),
		settingsService.getSettings().catch(() => ({
			businessName: 'Sede de Bebidas',
			address: null,
			phone: null,
			ticketFooter: null,
			cardSurchargePercent: 0
		})),
		offersService.getOffers(false).catch(() => [])
	]);

	return { session, settings, offers };
};
