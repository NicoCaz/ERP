import { settingsService } from '$lib/server/settings';
import type { PageServerLoad } from './$types';

export interface Settings {
	businessName: string;
	address: string;
	phone: string;
	ticketFooter: string;
	whatsappNumber: string;
	cardSurchargePercent: number;
}

export const load: PageServerLoad = async () => {
	try {
		const s = await settingsService.getSettings();
		return {
			settings: {
				businessName: s.businessName,
				address: s.address ?? '',
				phone: s.phone ?? '',
				ticketFooter: s.ticketFooter ?? '',
				whatsappNumber: s.whatsappNumber ?? '',
				cardSurchargePercent: Number(s.cardSurchargePercent)
			} satisfies Settings
		};
	} catch (e) {
		console.error('Error cargando configuración:', e);
		return {
			settings: {
				businessName: '',
				address: '',
				phone: '',
				ticketFooter: '',
				whatsappNumber: '',
				cardSurchargePercent: 0
			} satisfies Settings
		};
	}
};
