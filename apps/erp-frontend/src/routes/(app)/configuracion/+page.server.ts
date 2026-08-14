import { api } from '$lib/services/api';
import type { PageServerLoad } from './$types';

export interface Settings {
	businessName: string;
	address: string;
	phone: string;
	ticketFooter: string;
	whatsappNumber: string;
	cardSurchargePercent: number;
}

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	try {
		const settings = await api.get<Settings>('/settings', options);
		return { settings, token };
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
			} satisfies Settings,
			token
		};
	}
};
