import { error } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { saleSource, summarizeDay, type SaleSource } from '$lib/day-report';

/** Load compartido de los resumenes del dia: cada caja y el backoffice ven solo lo suyo. */
export async function loadDaySummary(url: URL, source: string, label?: string) {
	const date = url.searchParams.get('date') || todayInArgentina();
	if (!isIsoDate(date)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');

	const [sales, settings] = await run(() =>
		Promise.all([posService.findSalesByDay(date), settingsService.getSettings().catch(() => null)])
	);

	const computedLabel =
		label ??
		(source.startsWith('CAJA_')
			? `Caja ${source.replace('CAJA_', '')}`
			: source === 'DISTRIBUIDORA'
				? 'Caja Distribuidora'
				: 'Backoffice');

	return {
		date,
		label: computedLabel,
		summary: summarizeDay(sales.filter((s) => saleSource(s) === source)),
		settings: settings ?? { businessName: 'Sede de Bebidas', address: null, phone: null },
	};
}
