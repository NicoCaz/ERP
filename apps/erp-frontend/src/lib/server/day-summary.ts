import { reportHandledError } from './report-error';
import { error } from '@sveltejs/kit';
import { and, eq, gte, inArray, isNotNull, isNull, lt, ne, sql } from 'drizzle-orm';
import { db, schema } from '$lib/server/db';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { debtCollectedSums } from '$lib/server/ledger';
import { argentineDayRangeUtc, daysBetweenIso, isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { summarizeByDay, summarizeClosings, summarizeDay } from '$lib/day-report';

const MAX_RANGE_DAYS = 92;

export const DAY_SUMMARY_SOURCES = ['BO', 'CAJA_1', 'CAJA_2', 'CAJA_3', 'CAJA_4', 'LOCAL', 'DISTRIBUIDORA'] as const;
export type DaySummarySource = (typeof DAY_SUMMARY_SOURCES)[number];

export function isDaySummarySource(value: string): value is DaySummarySource {
	return (DAY_SUMMARY_SOURCES as readonly string[]).includes(value);
}

/**
 * SQL filters for one source, pushed to the three queries (sales, closings, withdrawals).
 * The source is validated against DAY_SUMMARY_SOURCES first, so the caja number is 1..4.
 */
function sourceFilters(source: DaySummarySource) {
	const { cashSessions: cs, orders } = schema;
	const caja = source.startsWith('CAJA_') ? Number(source.slice(5)) : null;
	const sessionWhere =
		source === 'BO'
			? sql`false`
			: source === 'DISTRIBUIDORA'
				? eq(cs.channel, 'DISTRIBUIDORA')
				: caja !== null
					? and(eq(cs.channel, 'LOCAL'), eq(cs.cajaNumber, caja))
					: eq(cs.channel, 'LOCAL');
	const sessionIds = db.select({ id: cs.id }).from(cs).where(sessionWhere);
	const salesWhere =
		source === 'BO'
			? isNull(orders.cashSessionId)
			: source === 'DISTRIBUIDORA'
				? and(eq(orders.channel, 'DISTRIBUIDORA'), isNotNull(orders.cashSessionId))
				: // CAJA_N and LOCAL: by session, so an order without a session only ever counts as BO.
					inArray(orders.cashSessionId, sessionIds);
	// Withdrawals and cash debt collections belong to the source's sessions, whenever those sessions opened.
	const movementsWhere = source === 'BO' ? sql`false` : inArray(schema.cashMovements.cashSessionId, sessionIds);
	const debtWhere = source === 'BO' ? sql`false` : inArray(schema.accountTransactions.cashSessionId, sessionIds);
	return { sessionWhere, salesWhere, movementsWhere, debtWhere };
}

/**
 * Load compartido de los resumenes: cada caja y el backoffice ven solo lo suyo.
 * `?date=` un dia; `?from=&to=` un rango (ej. el mes) para la misma caja.
 */
export async function loadDaySummary(url: URL, source: string, label?: string) {
	if (!isDaySummarySource(source)) error(400, 'Caja invalida.');
	const filters = sourceFilters(source);
	const from = url.searchParams.get('from') || url.searchParams.get('date') || todayInArgentina();
	const to = url.searchParams.get('to') || from;
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	if (to < from) error(400, 'La fecha "hasta" es anterior a "desde".');
	if (daysBetweenIso(from, to) > MAX_RANGE_DAYS) error(400, `El rango no puede superar ${MAX_RANGE_DAYS} días.`);

	// Cierres: sesiones de esta caja abiertas en el rango.
	// Retiros y cobros de deuda: por fecha de la operacion, asi una caja que quedo abierta
	// de un dia para el otro no manda operaciones del dia siguiente al dia de apertura.
	const [sales, settings, sessions, movements, debtPeriodRows] = await run(() =>
		Promise.all([
			posService.findSalesByDay(from, to, filters.salesWhere),
			settingsService.getSettings().catch((err) => (reportHandledError(err), null)),
			db.query.cashSessions.findMany({
				where: and(
					filters.sessionWhere,
					gte(schema.cashSessions.openedAt, argentineDayRangeUtc(from).from),
					lt(schema.cashSessions.openedAt, argentineDayRangeUtc(to).to)
				),
				columns: {
					id: true,
					channel: true,
					cajaNumber: true,
					status: true,
					openingCash: true,
					closingCash: true,
					closedAt: true,
					reconciliationAmount: true,
					reconciliationNote: true,
					reconciledAt: true,
				},
				with: {
					user: { columns: { username: true } },
					reconciledBy: { columns: { username: true } },
					movements: { columns: { amount: true, status: true } },
				},
			}),
			db.query.cashMovements.findMany({
				where: and(
					eq(schema.cashMovements.status, 'ACTIVE'),
					filters.movementsWhere,
					gte(schema.cashMovements.createdAt, argentineDayRangeUtc(from).from),
					lt(schema.cashMovements.createdAt, argentineDayRangeUtc(to).to)
				),
				columns: { type: true, amount: true, description: true, payee: true, createdAt: true },
			}),
			db
				.select(debtCollectedSums)
				.from(schema.accountTransactions)
				.where(
					and(
						eq(schema.accountTransactions.type, 'PAYMENT'),
						filters.debtWhere,
						gte(schema.accountTransactions.createdAt, argentineDayRangeUtc(from).from),
						lt(schema.accountTransactions.createdAt, argentineDayRangeUtc(to).to)
					)
				),
		])
	);

	// Efectivo de ventas y cobros de deuda por sesion (turno completo, incluso nocturno o sin ventas).
	const ids = sessions.map((s) => s.id);
	const [cashRows, debtRows] = ids.length
		? await run(() =>
				Promise.all([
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
						.groupBy(schema.orders.cashSessionId),
					db
						.select({
							id: schema.accountTransactions.cashSessionId,
							debt: debtCollectedSums.cash,
						})
						.from(schema.accountTransactions)
						.where(
							and(
								inArray(schema.accountTransactions.cashSessionId, ids),
								eq(schema.accountTransactions.type, 'PAYMENT')
							)
						)
						.groupBy(schema.accountTransactions.cashSessionId),
				])
			)
		: [[], []];
	const closings = summarizeClosings(
		sessions,
		Object.fromEntries(cashRows.filter((r) => r.id).map((r) => [r.id!, Number(r.cash)])),
		Object.fromEntries(debtRows.filter((r) => r.id).map((r) => [r.id!, Number(r.debt)]))
	);
	const totalDebtCollected = Number(debtPeriodRows[0]?.cash ?? 0);
	const totalDebtQr = Number(debtPeriodRows[0]?.qr ?? 0);

	// Anulados afuera: el total y el detalle salen de la misma lista.
	const withdrawals = movements
		.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
		.map((m) => ({ ...m, amount: Number(m.amount) }));
	const withdrawn = withdrawals.reduce((sum, m) => sum + m.amount, 0);

	const computedLabel =
		label ??
		(source.startsWith('CAJA_')
			? `Caja ${source.replace('CAJA_', '')}`
			: source === 'DISTRIBUIDORA'
				? 'Caja Distribuidora'
				: source === 'LOCAL'
					? 'Cajas locales'
					: 'Backoffice');

	return {
		date: from,
		from,
		to,
		source,
		label: computedLabel,
		summary: summarizeDay(sales),
		byDay: summarizeByDay(sales),
		totalDebtCollected,
		totalDebtQr,
		withdrawn: Math.round(withdrawn * 100) / 100,
		withdrawals,
		closings,
		settings: settings ?? { businessName: 'Sede de Bebidas', address: null, phone: null },
	};
}
