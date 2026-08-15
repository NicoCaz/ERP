import { cashSessionService } from '$lib/server/cash-session';
import { settingsService } from '$lib/server/settings';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [session, settings] = await Promise.all([
		cashSessionService.getActive(locals.user!.id, 'DISTRIBUIDORA').catch(() => null),
		settingsService.getSettings().catch(() => ({
			businessName: 'Sede de Bebidas',
			address: null,
			phone: null,
			ticketFooter: null,
			cardSurchargePercent: 0
		}))
	]);

	return { session, settings };
};
