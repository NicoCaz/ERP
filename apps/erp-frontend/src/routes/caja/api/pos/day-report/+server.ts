import { error } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { BusinessError } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { buildAllSalesCsv, buildDetailedCsv } from '$lib/day-report';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const date = url.searchParams.get('date') || todayInArgentina();
	if (!isIsoDate(date)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');

	const scope = url.searchParams.get('scope') === 'detallado' ? 'detallado' : 'todas';

	try {
		const [sales, settings] = await Promise.all([
			posService.findSalesByDay(date),
			settingsService.getSettings().catch(() => null),
		]);

		const businessName = settings?.businessName ?? 'Sede de Bebidas';
		const body =
			scope === 'detallado'
				? buildDetailedCsv(sales, date, businessName)
				: buildAllSalesCsv(sales, date, businessName);

		const filename = `${scope === 'detallado' ? 'resumen-detallado' : 'resumen-dia'}-${date}.csv`;

		// BOM: sin él, Excel en Windows abre el CSV en latin-1 y rompe los acentos.
		return new Response('﻿' + body, {
			headers: {
				'Content-Type': 'text/csv;charset=utf-8',
				'Content-Disposition': `attachment; filename="${filename}"`,
				'Cache-Control': 'no-store',
			},
		});
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
