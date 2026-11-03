import { error } from '@sveltejs/kit';
import { and, gte, lt } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { argentineDayRangeUtc, isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { saleSource, sessionSource, summarizeByDay, summarizeDay } from '$lib/day-report';

/**
 * Load compartido de los resumenes: cada caja y el backoffice ven solo lo suyo.
 * `?date=` un dia; `?from=&to=` un rango (ej. el mes) para la misma caja.
 */
export async function loadDaySummary(url: URL, source: string, label?: string) {
	const from = url.searchParams.get('from') || url.searchParams.get('date') || todayInArgentina();
	const to = url.searchParams.get('to') || from;
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	if (to < from) error(400, 'La fecha "hasta" es anterior a "desde".');

	// Retiros: movimientos activos de las sesiones de esta caja abiertas en el rango (igual que Reportes).
	const [sales, settings, sessions] = await run(() =>
		Promise.all([
			posService.findSalesByDay(from, to),
			settingsService.getSettings().catch(() => null),
			db.query.cashSessions.findMany({
				where: and(
					gte(schema.cashSessions.openedAt, argentineDayRangeUtc(from).from),
					lt(schema.cashSessions.openedAt, argentineDayRangeUtc(to).to)
				),
				columns: { channel: true, cajaNumber: true },
				with: {
					movements: {
						columns: { type: true, amount: true, description: true, payee: true, status: true, createdAt: true },
					},
				},
			}),
		])
	);

	// Anulados afuera: el total y el detalle salen de la misma lista.
	const withdrawals = sessions
		.filter((s) => sessionSource(s) === source)
		.flatMap((s) => s.movements)
		.filter((m) => m.status === 'ACTIVE')
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
		.map(({ status, ...m }) => ({ ...m, amount: Number(m.amount) }));
	const withdrawn = withdrawals.reduce((sum, m) => sum + m.amount, 0);

	const computedLabel =
		label ??
		(source.startsWith('CAJA_')
			? `Caja ${source.replace('CAJA_', '')}`
			: source === 'DISTRIBUIDORA'
				? 'Caja Distribuidora'
				: 'Backoffice');

	const sourceSales = sales.filter((s) => saleSource(s) === source);

	return {
		date: from,
		from,
		to,
		source,
		label: computedLabel,
		summary: summarizeDay(sourceSales),
		byDay: summarizeByDay(sourceSales),
		withdrawn: Math.round(withdrawn * 100) / 100,
		withdrawals,
		settings: settings ?? { businessName: 'Sede de Bebidas', address: null, phone: null },
	};
}
