// node apps/erp-frontend/scripts/check-historical-reconciliation.mjs — sin Postgres.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

const vite = await createServer({
	root,
	configFile: false,
	server: { middlewareMode: true },
	resolve: { alias: { $lib: `${root}src/lib` } },
	plugins: [
		{
			name: 'mock-historical-db',
			enforce: 'pre',
			resolveId(id) {
				if (id === './db' || id === '$lib/server/db' || id === `${root}src/lib/server/db`) return '\0mock-hist-db';
				if (id === './env' || id === '$lib/server/env' || id === `${root}src/lib/server/env`) return '\0mock-hist-env';
				if (id === '$lib/server/pos') return '\0mock-hist-pos';
				if (id === '$lib/server/settings') return '\0mock-hist-settings';
			},
			load(id) {
				if (id === '\0mock-hist-env') return `export const env = {};`;
				if (id === '\0mock-hist-settings') {
					return `export const settingsService = { getSettings: async () => ({ businessName: 'Sede Test', address: null, phone: null }) };`;
				}
				if (id === '\0mock-hist-pos') {
					return `
						import { state, inRange } from '\0mock-hist-db';
						export const posService = {
							findSalesByDay: async (from, to, sourceWhere) => {
								const source = state.currentSource;
								return state.orders.filter((o) => {
									if (o.status === 'CANCELLED') return false;
									if (!inRange(o.createdAt, from, to)) return false;
									if (source === 'BO') return !o.cashSessionId;
									const s = state.sessions.find((x) => x.id === o.cashSessionId);
									if (!s) return false;
									if (source === 'DISTRIBUIDORA') return s.channel === 'DISTRIBUIDORA';
									if (source === 'LOCAL') return s.channel === 'LOCAL';
									if (source?.startsWith('CAJA_')) return s.channel === 'LOCAL' && s.cajaNumber === Number(source.slice(5));
									return true;
								});
							}
						};
					`;
				}
				if (id === '\0mock-hist-db') {
					return `
						import * as schema from '${root}src/lib/server/db/schema.ts';
						import { argentineDayRangeUtc } from '${root}src/lib/pos-invoicing.js';
						export { schema };

						export const state = {
							currentSource: null,
							sessions: [],
							orders: [],
							payments: [],
							movements: [],
							transactions: [],
						};

						export function inRange(dateVal, fromIso, toIso) {
							const d = new Date(dateVal).getTime();
							return d >= argentineDayRangeUtc(fromIso).from.getTime() && d < argentineDayRangeUtc(toIso).to.getTime();
						}

						function extractValues(node, out = []) {
							if (node == null) return out;
							if (Array.isArray(node)) {
								for (const item of node) extractValues(item, out);
								return out;
							}
							if (node instanceof Date || typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
								out.push(node);
								return out;
							}
							if (typeof node !== 'object') return out;
							if (node.constructor?.name === 'StringChunk') return out;
							if (node.constructor?.name === 'Param' || ('value' in node && 'encoder' in node)) {
								if (Array.isArray(node.value)) out.push(...node.value);
								else out.push(node.value);
								return out;
							}
							if (Array.isArray(node.queryChunks)) {
								for (const chunk of node.queryChunks) extractValues(chunk, out);
							}
							return out;
						}

						function extractStrings(node, out = []) {
							if (!node || typeof node !== 'object') return out;
							if (node.constructor?.name === 'StringChunk' && Array.isArray(node.value)) {
								out.push(node.value.join(''));
								return out;
							}
							if (Array.isArray(node.queryChunks)) {
								for (const chunk of node.queryChunks) extractStrings(chunk, out);
							}
							return out;
						}

						function sessionMatchesSource(s, source) {
							if (!source) return true;
							if (source === 'BO') return false;
							if (source === 'DISTRIBUIDORA') return s.channel === 'DISTRIBUIDORA';
							if (source === 'LOCAL') return s.channel === 'LOCAL';
							if (source.startsWith('CAJA_')) return s.channel === 'LOCAL' && s.cajaNumber === Number(source.slice(5));
							return true;
						}

						export const db = {
							query: {
								orders: {
									findMany: async ({ where }) => {
										const dates = extractValues(where).filter((v) => v instanceof Date);
										const [from, to] = dates;
										return state.orders
											.filter((o) => o.status !== 'CANCELLED' && o.createdAt >= from && o.createdAt < to)
											.map((o) => ({
												...o,
												cashSession: state.sessions.find((s) => s.id === o.cashSessionId) ?? null,
											}));
									}
								},
								cashSessions: {
									findMany: async ({ where }) => {
										const dates = extractValues(where).filter((v) => v instanceof Date);
										const [from, to] = dates;
										const sqlText = extractStrings(where).join(' ');
										if (sqlText.includes('false')) return [];
										return state.sessions.filter(
											(s) => sessionMatchesSource(s, state.currentSource) && s.openedAt >= from && s.openedAt < to
										);
									}
								},
								cashMovements: {
									findMany: async ({ where }) => {
										const dates = extractValues(where).filter((v) => v instanceof Date);
										const [from, to] = dates;
										const sqlText = extractStrings(where).join(' ');
										if (sqlText.includes('false')) return [];
										return state.movements.filter((m) => {
											if (m.status !== 'ACTIVE') return false;
											const s = state.sessions.find((x) => x.id === m.cashSessionId);
											return s && sessionMatchesSource(s, state.currentSource) && m.createdAt >= from && m.createdAt < to;
										});
									}
								},
								accountTransactions: {
									findMany: async ({ where }) => {
										const dates = extractValues(where).filter((v) => v instanceof Date);
										const [from, to] = dates;
										return state.transactions
											.filter((t) => t.type === 'PAYMENT' && t.cashSessionId && t.createdAt >= from && t.createdAt < to)
											.map((t) => ({
												...t,
												cashSession: state.sessions.find((s) => s.id === t.cashSessionId) ?? null,
											}));
									}
								}
							},
							select: () => ({
								from: (table) => {
									const builder = {
										_table: table,
										_where: null,
										_grouped: false,
										innerJoin() { return this; },
										where(w) { this._where = w; return this; },
										groupBy() { this._grouped = true; return this; },
										then(resolve, reject) {
											Promise.resolve().then(() => {
												const vals = extractValues(this._where);
												const dates = vals.filter((v) => v instanceof Date);
												const sqlText = extractStrings(this._where).join(' ');
												if (this._table === schema.payments) {
													const sessionIds = new Set(vals.filter((v) => typeof v === 'string' && v.startsWith('sess-')));
													const bySession = new Map();
													for (const o of state.orders) {
														if (o.status === 'CANCELLED' || !sessionIds.has(o.cashSessionId)) continue;
														for (const p of o.payments) {
															if (p.method === 'CASH') {
																bySession.set(o.cashSessionId, (bySession.get(o.cashSessionId) ?? 0) + Number(p.amount));
															}
														}
													}
													return [...bySession.entries()].map(([id, total]) => ({
														id,
														sessionId: id,
														cash: total.toFixed(2),
														total: total.toFixed(2),
													}));
												}
												if (this._table === schema.accountTransactions) {
													if (sqlText.includes('false')) return [{ cash: '0.00', qr: '0.00' }];
													if (this._grouped) {
														const sessionIds = new Set(vals.filter((v) => typeof v === 'string' && v.startsWith('sess-')));
														const bySession = new Map();
														for (const t of state.transactions) {
															if (t.type !== 'PAYMENT' || !sessionIds.has(t.cashSessionId)) continue;
															bySession.set(t.cashSessionId, (bySession.get(t.cashSessionId) ?? 0) + -Number(t.amount));
														}
														return [...bySession.entries()].map(([id, total]) => ({
															id,
															sessionId: id,
															debt: total.toFixed(2),
															cash: total.toFixed(2),
															qr: '0.00',
														}));
													}
													const [from, to] = dates;
													const total = state.transactions
														.filter((t) => {
															if (t.type !== 'PAYMENT' || !t.cashSessionId) return false;
															const s = state.sessions.find((x) => x.id === t.cashSessionId);
															return s && sessionMatchesSource(s, state.currentSource) && t.createdAt >= from && t.createdAt < to;
														})
														.reduce((sum, t) => sum + -Number(t.amount), 0);
													return [{ cash: total.toFixed(2), qr: '0.00' }];
												}
												return [];
											}).then(resolve, reject);
										}
									};
									return builder;
								}
							})
						};
					`;
				}
			}
		}
	]
});

try {
	const { state } = await vite.ssrLoadModule('\0mock-hist-db');
	const { loadDaySummary } = await vite.ssrLoadModule('/src/lib/server/day-summary.ts');
	const { reportsService } = await vite.ssrLoadModule('/src/lib/server/reports.ts');

	// Overnight shift on Caja 1:
	// - Opened Day 1 (2026-12-18 20:00 ART = 23:00 UTC) with openingCash 1000
	// - Day 1 sale at 22:00 ART (2026-12-19 01:00 UTC): 10000 = 6000 CASH + 4000 ACCOUNT
	// - Day 2 debt collection at 01:00 ART (2026-12-19 04:00 UTC): 4000 cash (0 sales on Day 2)
	// - Closed Day 2 at 02:00 ART (2026-12-19 05:00 UTC) with closingCash 11000 (1000 + 6000 + 4000)
	// Plus a backoffice payment (cashSessionId: null) that must NEVER enter caja cash totals.
	state.sessions.push({
		id: 'sess-overnight',
		channel: 'LOCAL',
		cajaNumber: 1,
		status: 'CLOSED',
		openingCash: '1000.00',
		closingCash: '11000.00',
		openedAt: new Date('2026-12-18T23:00:00.000Z'),
		closedAt: new Date('2026-12-19T05:00:00.000Z'),
		user: { username: 'cajero1' },
		movements: []
	});
	state.orders.push({
		id: 'ord-1',
		orderNumber: 1,
		createdAt: new Date('2026-12-19T01:00:00.000Z'), // 22:00 ART on 2026-12-18
		total: '10000.00',
		channel: 'LOCAL',
		status: 'CONFIRMED',
		cashSessionId: 'sess-overnight',
		priceTier: { name: 'Local', isDefault: true },
		items: [{ productId: 'p1', quantity: 1, unitPrice: '10000.00', unitCost: '5000.00', subtotal: '10000.00', description: 'Bebida', product: { id: 'p1', name: 'Bebida', sku: 'B1' } }],
		payments: [
			{ method: 'CASH', amount: '6000.00', surcharge: '0.00' },
			{ method: 'ACCOUNT', amount: '4000.00', surcharge: '0.00' }
		],
		invoices: []
	});
	state.transactions.push(
		{
			id: 'tx-debt-1',
			type: 'PAYMENT',
			amount: '-4000.00',
			cashSessionId: 'sess-overnight',
			createdAt: new Date('2026-12-19T04:00:00.000Z') // 01:00 ART on 2026-12-19
		},
		{
			id: 'tx-bo-payment',
			type: 'PAYMENT',
			amount: '-9999.00',
			cashSessionId: null,
			createdAt: new Date('2026-12-19T15:00:00.000Z')
		}
	);

	// --- loadDaySummary Day 1 (2026-12-18) ---
	state.currentSource = 'CAJA_1';
	const day1Summary = await loadDaySummary(new URL('http://localhost/caja/resumen?date=2026-12-18'), 'CAJA_1');
	assert.equal(day1Summary.summary.count, 1);
	assert.equal(day1Summary.summary.charged, 10000);
	assert.equal(day1Summary.totalDebtCollected, 0, 'collection occurred on Day 2, not Day 1');
	assert.equal(day1Summary.closings.rows.length, 1);
	assert.equal(day1Summary.closings.rows[0].expected, 11000, 'whole overnight session includes Day 2 debt collection');
	assert.equal(day1Summary.closings.rows[0].diff, 0);

	// --- loadDaySummary Day 2 (2026-12-19) ---
	const day2Summary = await loadDaySummary(new URL('http://localhost/caja/resumen?date=2026-12-19'), 'CAJA_1');
	assert.equal(day2Summary.summary.count, 0, 'no Day 2 sales');
	assert.equal(day2Summary.summary.charged, 0, 'debt collection never counts as Day 2 sales');
	assert.equal(day2Summary.totalDebtCollected, 4000, 'top-level totalDebtCollected by collection date');

	// --- loadDaySummary BO ignores cash-session debt collections ---
	state.currentSource = 'BO';
	const boSummary = await loadDaySummary(new URL('http://localhost/ventas/resumen?date=2026-12-19'), 'BO');
	assert.equal(boSummary.totalDebtCollected, 0);

	// --- reportsService.getDailySalesBreakdown ---
	state.currentSource = null;
	const reportDay1 = await reportsService.getDailySalesBreakdown('2026-12-18');
	const r1Caja1 = reportDay1.cajas.find((c) => c.key === 'CAJA_1');
	assert.equal(reportDay1.totalRevenue, 10000);
	assert.equal(reportDay1.totalDebtCollected, 0);
	assert.equal(r1Caja1.session.totalDebtCollected, 4000);
	assert.equal(r1Caja1.session.expectedCash, 11000);
	assert.equal(r1Caja1.session.difference, 0);

	const reportDay2 = await reportsService.getDailySalesBreakdown('2026-12-19');
	const r2Caja1 = reportDay2.cajas.find((c) => c.key === 'CAJA_1');
	assert.equal(reportDay2.salesCount, 0);
	assert.equal(reportDay2.totalRevenue, 0, 'debt collection excluded from sales revenue');
	assert.equal(reportDay2.totalDebtCollected, 4000, 'top-level totalDebtCollected by collection date');
	assert.ok(r2Caja1.session, 'overnight session with 0 Day 2 sales still reconciled via Day 2 debt collection');
	assert.equal(r2Caja1.session.totalDebtCollected, 4000);
	assert.equal(r2Caja1.session.expectedCash, 11000);
	assert.equal(r2Caja1.session.difference, 0);

	console.log('OK: reconciliacion historica (day-summary, reports, turnos nocturnos y turnos sin ventas).');
} finally {
	await vite.close();
}
