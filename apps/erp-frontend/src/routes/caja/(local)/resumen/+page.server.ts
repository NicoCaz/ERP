import { error } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { summarizeDay } from '$lib/day-report';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const date = url.searchParams.get('date') || todayInArgentina();
	if (!isIsoDate(date)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');

	const [sales, settings] = await run(() =>
		Promise.all([posService.findSalesByDay(date), settingsService.getSettings().catch(() => null)])
	);

	return {
		date,
		summary: summarizeDay(sales),
		settings: settings ?? { businessName: 'Sede de Bebidas', address: null, phone: null },
	};
};
