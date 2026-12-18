import { error } from '@sveltejs/kit';
import { and, eq, gte, inArray, lt, ne, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { argentineDayRangeUtc, daysBetweenIso, isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { saleSource, sessionSource, summarizeByDay, summarizeClosings, summarizeDay } from '$lib/day-report';

const MAX_RANGE_DAYS = 92;

/** SQL side of sessionSource: only the sessions of this register; BO has none. */
function sessionSourceWhere(source: string) {
	if (source === 'DISTRIBUIDORA') return eq(schema.cashSessions.channel, 'DISTRIBUIDORA');
	const caja = /^CAJA_(\d+)$/.exec(source);
	if (caja) return and(eq(schema.cashSessions.channel, 'LOCAL'), eq(schema.cashSessions.cajaNumber, Number(caja[1])));
	return sql`false`;
}

/**
 * Load compartido de los resumenes: cada caja y el backoffice ven solo lo suyo.
 * `?date=` un dia; `?from=&to=` un rango (ej. el mes) para la misma caja.
 */
export async function loadDaySummary(url: URL, source: string, label?: string) {
	const from = url.searchParams.get('from') || url.searchParams.get('date') || todayInArgentina();
	const to = url.searchParams.get('to') || from;
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	if (to < from) error(400, 'La fecha "hasta" es anterior a "desde".');
	if (daysBetweenIso(from, to) > MAX_RANGE_DAYS) error(400, `El rango no puede superar ${MAX_RANGE_DAYS} días.`);

	// Cierres: sesiones de esta caja abiertas en el rango.
	// Retiros: por fecha del movimiento, asi una caja que quedo abierta de un dia
	// para el otro no manda los retiros del dia siguiente al dia de apertura.
	const [sales, settings, sessions, movements] = await run(() =>
		Promise.all([
			posService.findSalesByDay(from, to),
			settingsService.getSettings().catch(() => null),
			db.query.cashSessions.findMany({
				where: and(
					sessionSourceWhere(source),
					gte(schema.cashSessions.openedAt, argentineDayRangeUtc(from).from),
					lt(schema.cashSessions.openedAt, argentineDayRangeUtc(to).to)
				),
				columns: { id: true, channel: true, cajaNumber: true, status: true, openingCash: true, closingCash: true, closedAt: true },
				with: {
					user: { columns: { username: true } },
					movements: { columns: { amount: true, status: true } },
				},
			}),
			db.query.cashMovements.findMany({
				where: and(
					eq(schema.cashMovements.status, 'ACTIVE'),
					gte(schema.cashMovements.createdAt, argentineDayRangeUtc(from).from),
					lt(schema.cashMovements.createdAt, argentineDayRangeUtc(to).to)
				),
				columns: { type: true, amount: true, description: true, payee: true, createdAt: true },
				with: { cashSession: { columns: { channel: true, cajaNumber: true } } },
			}),
		])
	);

	const sourceSessions = sessions.filter((s) => sessionSource(s) === source);

	// Efectivo cobrado por sesion, mismo filtro que getSessionSummary (lo que vio el cajero al cerrar).
	const ids = sourceSessions.map((s) => s.id);
	const cashRows = ids.length
		? await run(() =>
				db
					.select({ id: schema.orders.cashSessionId, cash: sql<string>`sum(${schema.payments.amount})` })
					.from(schema.payments)
					.innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
					.where(
						and(
							inArray(schema.orders.cashSessionId, ids),
							ne(schema.orders.status, 'CANCELLED'),
							eq(schema.payments.method, 'CASH')
						)
					)
					.groupBy(schema.orders.cashSessionId)
			)
		: [];
	const closings = summarizeClosings(
		sourceSessions,
		Object.fromEntries(cashRows.map((r) => [r.id, Number(r.cash)]))
	);

	// Anulados afuera: el total y el detalle salen de la misma lista.
	const withdrawals = movements
		.filter((m) => sessionSource(m.cashSession) === source)
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
		.map(({ cashSession, ...m }) => ({ ...m, amount: Number(m.amount) }));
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
		closings,
		settings: settings ?? { businessName: 'Sede de Bebidas', address: null, phone: null },
	};
}
