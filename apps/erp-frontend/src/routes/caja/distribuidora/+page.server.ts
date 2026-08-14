import { settingsService } from '$lib/server/settings';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => {
	const settings = await settingsService.getSettings().catch(() => ({
		businessName: 'Sede de Bebidas',
		address: null,
		phone: null,
		ticketFooter: null,
		cardSurchargePercent: 0
	}));

	return { settings };
};
