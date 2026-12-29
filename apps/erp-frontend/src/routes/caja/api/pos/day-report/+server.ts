import { reportHandledError } from '$lib/server/report-error';
import { error } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { requireCajaChannel } from '$lib/server/auth';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { buildDetailedCsv, saleSource } from '$lib/day-report';
import type { RequestHandler } from './$types';

/** CSV de comprobantes de la caja local. El resumen del dia se imprime en /caja/resumen. */
export const GET: RequestHandler = async ({ url, locals }) => {
	requireCajaChannel(locals, 'LOCAL');
	const date = url.searchParams.get('date') || todayInArgentina();
	if (!isIsoDate(date)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');

	const [sales, settings] = await run(() =>
		Promise.all([posService.findSalesByDay(date), settingsService.getSettings().catch((err) => (reportHandledError(err), null))])
	);

	const cajaParam = url.searchParams.get('caja');
	const cajaNumber = cajaParam ? Number(cajaParam) : null;
	const local = sales.filter((s) => {
		const src = saleSource(s);
		return cajaNumber ? src === `CAJA_${cajaNumber}` : src.startsWith('CAJA_');
	});
	const body = buildDetailedCsv(local, date, settings?.businessName ?? 'Sede de Bebidas');

	// BOM: sin él, Excel en Windows abre el CSV en latin-1 y rompe los acentos.
	return new Response('\ufeff' + body, {
		headers: {
			'Content-Type': 'text/csv;charset=utf-8',
			'Content-Disposition': `attachment; filename="resumen-detallado-${date}.csv"`,
			'Cache-Control': 'no-store',
		},
	});
};
