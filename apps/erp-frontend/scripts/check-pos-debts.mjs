// node apps/erp-frontend/scripts/check-pos-debts.mjs — DB en memoria con locks simulados, sin Postgres.
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));

const CLIENT_ANA = '11111111-1111-4111-8111-111111111111';
const CLIENT_LUIS = '22222222-2222-4222-8222-222222222222';
const CLIENT_CF = '33333333-3333-4333-8333-333333333333';
const CLIENT_INACTIVE = '44444444-4444-4444-8444-444444444444';
const SESSION_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SESSION_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SESSION_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_CAJERO = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const REQ_1 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee1';
const REQ_2 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee2';
const REQ_3 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee3';
const REQ_4 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee4';
const REQ_5 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee5';
const REQ_6 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeee6';

const vite = await createServer({
	root,
	configFile: false,
	server: { middlewareMode: true },
	resolve: { alias: { $lib: `${root}src/lib` } },
	plugins: [
		{
			name: 'mock-pos-debts-db',
			enforce: 'pre',
			resolveId(id) {
				if (id === './db' || id === '$lib/server/db' || id === `${root}src/lib/server/db`) return '\0mock-debts-db';
				if (id === './env' || id === '$lib/server/env' || id === `${root}src/lib/server/env`) return '\0mock-debts-env';
				if (id === './cash-employees' || id === '$lib/server/cash-employees') return '\0mock-cash-employees';
				if (id === '$lib/server/auth') return '\0mock-debts-auth';
			},
			load(id) {
				if (id === '\0mock-debts-env') {
					return `export const env = {};`;
				}
				if (id === '\0mock-cash-employees') {
					return `export const cashEmployeeService = { list: async () => [] };`;
				}
				if (id === '\0mock-debts-auth') {
					return `
						import { error } from '@sveltejs/kit';
						import { canUseCajaChannel } from '$lib/caja-channel';
						export function requireCajaChannel(locals, channel) {
							if (!locals.user || !canUseCajaChannel(locals.user.role, channel)) {
								error(403, 'Tu usuario no tiene acceso a esta caja.');
							}
						}
					`;
				}
				if (id === '\0mock-debts-db') {
					return `
						import * as schema from '${root}src/lib/server/db/schema.ts';
						export { schema };

						export const state = {
							clients: [],
							sessions: [],
							orders: [],
							payments: [],
							movements: [],
							transactions: [],
							nextSeq: 1,
						};

						// Per-client async mutex mirroring PostgreSQL SELECT ... FOR NO KEY UPDATE on "Client".
						const clientLocks = new Map();
						async function acquireClientLock(clientId) {
							while (clientLocks.has(clientId)) await clientLocks.get(clientId);
							let release;
							const promise = new Promise((resolve) => { release = resolve; });
							clientLocks.set(clientId, promise);
							return () => { clientLocks.delete(clientId); release(); };
						}

						function extractValues(node, out = []) {
							if (node == null) return out;
							if (typeof node === 'string' || typeof node === 'number' || typeof node === 'boolean') {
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

						function latestBalanceOf(clientId) {
							const rows = state.transactions.filter((t) => t.clientId === clientId).sort((a, b) => b.seq - a.seq);
							return rows[0] ?? null;
						}

						function makeQueryApi(activeReleases) {
							return {
								execute: async (query) => {
									const text = extractStrings(query).join('');
									if (text.includes('FOR NO KEY UPDATE')) {
										const [clientId] = extractValues(query);
										const release = await acquireClientLock(clientId);
										activeReleases.push(release);
										// Yield one tick so concurrent callers actually contend on the lock.
										await new Promise((r) => setTimeout(r, 5));
									}
									return [];
								},
								query: {
									clients: {
										findFirst: async ({ where }) => {
											const [id] = extractValues(where);
											return state.clients.find((c) => c.id === id);
										},
										findMany: async ({ where }) => {
											const vals = extractValues(where);
											const pattern = vals.find((v) => typeof v === 'string' && v.startsWith('%'));
											const needle = pattern ? pattern.slice(1, -1).toLowerCase() : '';
											return state.clients
												.filter((c) => c.isActive && c.cuit !== '00000000000')
												.filter((c) =>
													!needle ||
													c.name.toLowerCase().includes(needle) ||
													(c.businessName ?? '').toLowerCase().includes(needle) ||
													(c.cuit ?? '').toLowerCase().includes(needle)
												)
												.sort((a, b) => a.name.localeCompare(b.name));
										}
									},
									accountTransactions: {
										findFirst: async ({ where, with: withRel }) => {
											const [val] = extractValues(where);
											const col = where?.queryChunks?.find((c) => c?.name)?.name;
											let found;
											if (col === 'clientRequestId') {
												found = state.transactions.find((t) => t.clientRequestId === val);
											} else {
												found = latestBalanceOf(val);
											}
											if (!found) return undefined;
											if (withRel?.cashSession) {
												const sess = state.sessions.find((s) => s.id === found.cashSessionId) ?? null;
												return { ...found, cashSession: sess ? { channel: sess.channel, cajaNumber: sess.cajaNumber } : null };
											}
											return found;
										}
									},
									cashSessions: {
										findFirst: async ({ where }) => {
											const vals = extractValues(where);
											const [status, channel, cajaNumber] = vals;
											return state.sessions.find(
												(s) => s.status === status && s.channel === channel && s.cajaNumber === cajaNumber
											);
										}
									},
									orders: {
										findMany: async ({ where }) => {
											const [sessionId] = extractValues(where);
											return state.orders
												.filter((o) => o.cashSessionId === sessionId && o.status !== 'CANCELLED')
												.map((o) => ({ ...o, priceTier: { name: 'Local', isDefault: true } }));
										}
									},
									cashMovements: {
										findMany: async ({ where }) => {
											const [sessionId] = extractValues(where);
											return state.movements.filter((m) => m.cashSessionId === sessionId);
										}
									}
								},
								select: (fields) => ({
									from: (table) => {
										const builder = {
											_table: table,
											_joined: null,
											_where: null,
											_groupBy: false,
											innerJoin(other) { this._joined = other; return this; },
											where(w) { this._where = w; return this; },
											orderBy() { return this; },
											groupBy() { this._groupBy = true; return this; },
											having() { return this; },
											limit() { return this; },
											for() { return this; },
											as(alias) { return { _alias: alias, _subquery: this }; },
											then(resolve, reject) {
												Promise.resolve().then(() => {
													const vals = extractValues(this._where);
													if (this._table === schema.containerMovements) return [];
													if (this._table === schema.cashSessions) {
														if (vals.length === 3) {
															const [status, channel, cajaNumber] = vals;
															return state.sessions.filter(
																(s) => s.status === status && s.channel === channel && s.cajaNumber === cajaNumber
															);
														}
														const [id] = vals;
														return state.sessions.filter((s) => s.id === id);
													}
													if (this._table === schema.accountTransactions) {
														const [sessionId] = vals;
														const sum = (qr) => state.transactions
															.filter((t) => t.cashSessionId === sessionId && t.type === 'PAYMENT' && (t.paymentMethod === 'QR') === qr)
															.reduce((acc, t) => acc + -Number(t.amount), 0)
															.toFixed(2);
														return [{ cash: sum(false), qr: sum(true) }];
													}
													if (this._table === schema.payments) {
														const [sessionId] = vals;
														const orderIds = new Set(
															state.orders
																.filter((o) => o.cashSessionId === sessionId && o.status !== 'CANCELLED')
																.map((o) => o.id)
														);
														const matching = state.payments.filter((p) => orderIds.has(p.orderId));
														if (this._groupBy) {
															const map = new Map();
															for (const p of matching) map.set(p.method, (map.get(p.method) ?? 0) + Number(p.amount));
															return [...map.entries()].map(([method, total]) => ({ method, total: total.toFixed(2) }));
														}
														const cash = matching
															.filter((p) => p.method === 'CASH')
															.reduce((acc, p) => acc + Number(p.amount), 0);
														return [{ total: cash.toFixed(2) }];
													}
													if (this._table === schema.orders) {
														const [sessionId] = vals;
														const orders = state.orders.filter((o) => o.cashSessionId === sessionId && o.status !== 'CANCELLED');
														const total = orders.reduce((acc, o) => acc + Number(o.total), 0);
														return [{ count: orders.length, total: total.toFixed(2) }];
													}
													if (this._table === schema.cashMovements) {
														const [sessionId] = vals;
														const total = state.movements
															.filter((m) => m.cashSessionId === sessionId && m.status === 'ACTIVE')
															.reduce((acc, m) => acc + Number(m.amount), 0);
														return [{ total: total.toFixed(2) }];
													}
													if (this._table === schema.clients && this._joined?._alias === 'latest_balances') {
														return state.clients
															.filter((c) => c.isActive && c.cuit !== '00000000000')
															.map((c) => ({ id: c.id, name: c.name, balance: Number(latestBalanceOf(c.id)?.balance ?? 0) }))
															.filter((r) => r.balance > 0)
															.sort((a, b) => b.balance - a.balance || a.name.localeCompare(b.name))
															.map((r) => ({ ...r, balance: r.balance.toFixed(2) }));
													}
													return [];
												}).then(resolve, reject);
											}
										};
										return builder;
									}
								}),
								selectDistinctOn: () => ({
									from: () => ({
										where: (w) => ({
											orderBy: async () => {
												const ids = extractValues(w);
												return ids
													.map((cid) => latestBalanceOf(cid))
													.filter(Boolean)
													.map((t) => ({ clientId: t.clientId, balance: t.balance }));
											}
										}),
										orderBy: () => ({ as: (alias) => ({ _alias: alias }) })
									})
								}),
								insert: (table) => ({
									values: (val) => ({
										returning: async () => {
											if (table === schema.accountTransactions) {
												if (val.clientRequestId && state.transactions.some((t) => t.clientRequestId === val.clientRequestId)) {
													const err = new Error('duplicate key value violates unique constraint "AccountTransaction_clientRequestId_key"');
													err.code = '23505';
													err.constraint_name = 'AccountTransaction_clientRequestId_key';
													throw err;
												}
												const row = {
													id: crypto.randomUUID(),
													seq: state.nextSeq++,
													createdAt: new Date(),
													updatedAt: new Date(),
													...val
												};
												state.transactions.push(row);
												return [row];
											}
											if (table === schema.cashMovements) {
												const row = { id: crypto.randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...val };
												state.movements.push(row);
												return [row];
											}
											return [val];
										}
									})
								}),
								update: (table) => ({
									set: (patch) => ({
										where: (w) => ({
											returning: async () => {
												if (table === schema.cashSessions) {
													const [id] = extractValues(w);
													const s = state.sessions.find((row) => row.id === id && row.status === 'OPEN');
													if (!s) return [];
													Object.assign(s, patch);
													return [s];
												}
												return [];
											}
										})
									})
								})
							};
						}

						export const db = {
							...makeQueryApi([]),
							transaction: async (fn) => {
								const releases = [];
								const tx = makeQueryApi(releases);
								try {
									return await fn(tx);
								} finally {
									for (const release of releases.reverse()) release();
								}
							}
						};
					`;
				}
			}
		}
	]
});

try {
	const { state, db } = await vite.ssrLoadModule('\0mock-debts-db');
	const { ledgerService } = await vite.ssrLoadModule('/src/lib/server/ledger.ts');
	const { cashSessionService } = await vite.ssrLoadModule('/src/lib/server/cash-session.ts');
	const { GET, POST } = await vite.ssrLoadModule('/src/routes/caja/api/pos/debts/+server.ts');

	const localLocals = { user: { id: USER_CAJERO, username: 'cajero1', role: 'CAJERO_LOCAL' } };
	const distLocals = { user: { id: USER_CAJERO, username: 'dist1', role: 'CAJERO_DISTRIBUIDORA' } };
	const cookies = { get: () => undefined };

	state.clients.push(
		{ id: CLIENT_ANA, name: 'Ana Perez', businessName: null, cuit: '27111111111', isActive: true },
		{ id: CLIENT_LUIS, name: 'Luis Gomez', businessName: null, cuit: null, isActive: true },
		{ id: CLIENT_CF, name: 'Consumidor Final', businessName: null, cuit: '00000000000', isActive: true },
		{ id: CLIENT_INACTIVE, name: 'Inactivo SA', businessName: null, cuit: '30999999999', isActive: false }
	);

	// 1. LOCAL guard on GET and POST
	await assert.rejects(
		() => GET({ url: new URL('http://localhost/caja/api/pos/debts?q='), locals: distLocals }),
		(err) => err.status === 403
	);
	await assert.rejects(
		() => POST({
			request: new Request('http://localhost/caja/api/pos/debts', { method: 'POST', body: '{}' }),
			locals: distLocals,
			cookies
		}),
		(err) => err.status === 403
	);

	// 2. Day 1: opening 5000, sale of 10000 (6000 CASH + 4000 ACCOUNT) for Ana
	state.sessions.push({
		id: SESSION_1,
		userId: USER_CAJERO,
		channel: 'LOCAL',
		cajaNumber: 1,
		status: 'OPEN',
		openingCash: '5000.00',
		closingCash: null,
		openedAt: new Date('2026-12-18T12:00:00Z'),
		closedAt: null
	});
	const orderId = '99999999-9999-4999-8999-999999999991';
	state.orders.push({ id: orderId, cashSessionId: SESSION_1, status: 'CONFIRMED', total: '10000.00' });
	state.payments.push(
		{ id: 'p1', orderId, method: 'CASH', amount: '6000.00', surcharge: '0.00' },
		{ id: 'p2', orderId, method: 'ACCOUNT', amount: '4000.00', surcharge: '0.00' }
	);
	await db.transaction((tx) => ledgerService.charge(tx, CLIENT_ANA, 4000, orderId));

	const day1Summary = await cashSessionService.getSessionSummary('LOCAL', 1);
	assert.equal(day1Summary.salesCount, 1);
	assert.equal(day1Summary.salesTotal, 10000);
	assert.equal(day1Summary.totalCash, 6000);
	assert.equal(day1Summary.totalAccount, 4000);
	assert.equal(day1Summary.totalDebtCollected, 0);
	assert.equal(day1Summary.expectedCash, 11000);

	// GET without q -> only debtors (Ana), excludes Luis (0), CF, inactive
	const debtorsRes = await GET({ url: new URL('http://localhost/caja/api/pos/debts?q='), locals: localLocals });
	assert.deepEqual(await debtorsRes.json(), [{ id: CLIENT_ANA, name: 'Ana Perez', balance: 4000 }]);

	// GET with q -> includes zero-balance eligible customer (Luis)
	const searchLuisRes = await GET({ url: new URL('http://localhost/caja/api/pos/debts?q=luis'), locals: localLocals });
	assert.deepEqual(await searchLuisRes.json(), [{ id: CLIENT_LUIS, name: 'Luis Gomez', balance: 0 }]);

	// Close Day 1 with expected 11000
	await cashSessionService.close(USER_CAJERO, {
		channel: 'LOCAL',
		cajaNumber: 1,
		sessionId: SESSION_1,
		closingCash: 11000,
		expectedCash: 11000
	});

	// 3. Reject collection on closed session (no open session)
	const postDebt = (payload) =>
		POST({
			request: new Request('http://localhost/caja/api/pos/debts', {
				method: 'POST',
				headers: { 'Content-Type': 'application/json' },
				body: JSON.stringify(payload)
			}),
			locals: localLocals,
			cookies
		});

	await assert.rejects(
		() => postDebt({ clientId: CLIENT_ANA, amount: 4000, cajaNumber: 1, sessionId: SESSION_1, clientRequestId: REQ_1 }),
		(err) => err.status === 409 && err.body?.code === 'CASH_SESSION_ALREADY_CLOSED'
	);

	// 4. Day 2: open Session 2 (opening 2000, 0 sales), collect 4000 from Ana
	state.sessions.push({
		id: SESSION_2,
		userId: USER_CAJERO,
		channel: 'LOCAL',
		cajaNumber: 1,
		status: 'OPEN',
		openingCash: '2000.00',
		closingCash: null,
		openedAt: new Date('2026-12-19T12:00:00Z'),
		closedAt: null
	});

	// Reject exact-cents violation and overpayment before valid collection
	await assert.rejects(
		() => postDebt({ clientId: CLIENT_ANA, amount: 10.005, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_1 }),
		(err) => err.status === 400 && err.body?.code === 'INVALID_DEBT_PAYMENT_AMOUNT'
	);
	await assert.rejects(
		() => postDebt({ clientId: CLIENT_ANA, amount: 4000.01, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_1 }),
		(err) => err.status === 409 && err.body?.code === 'DEBT_OVERPAYMENT'
	);
	// Reject wrong sessionId while Session 2 is open
	await assert.rejects(
		() => postDebt({ clientId: CLIENT_ANA, amount: 4000, cajaNumber: 1, sessionId: SESSION_1, clientRequestId: REQ_1 }),
		(err) => err.status === 409 && err.body?.code === 'CASH_SESSION_MISMATCH'
	);

	// Concurrent duplicate retry with the SAME clientRequestId -> both succeed with balance 0, single ledger row
	const [resA, resB] = await Promise.all([
		postDebt({ clientId: CLIENT_ANA, amount: 4000, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_1 }),
		postDebt({ clientId: CLIENT_ANA, amount: 4000, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_1 })
	]);
	assert.deepEqual(await resA.json(), { balance: 0 });
	assert.deepEqual(await resB.json(), { balance: 0 });
	const paymentRows = state.transactions.filter((t) => t.clientRequestId === REQ_1);
	assert.equal(paymentRows.length, 1);
	assert.equal(paymentRows[0].cashSessionId, SESSION_2);
	assert.equal(paymentRows[0].userId, USER_CAJERO);
	assert.equal(paymentRows[0].amount, '-4000.00');
	assert.equal(paymentRows[0].balance, '0.00');

	// Idempotency conflict if same key reused with a different amount
	await assert.rejects(
		() => postDebt({ clientId: CLIENT_ANA, amount: 2000, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_1 }),
		(err) => err.status === 409 && err.body?.code === 'IDEMPOTENCY_CONFLICT'
	);

	// Day 2 summary: sales unchanged (0), totalCash = 0, totalDebtCollected = 4000, expectedCash = 6000
	const day2Summary = await cashSessionService.getSessionSummary('LOCAL', 1);
	assert.equal(day2Summary.salesCount, 0);
	assert.equal(day2Summary.salesTotal, 0);
	assert.equal(day2Summary.totalCash, 0);
	assert.equal(day2Summary.totalAccount, 0);
	assert.equal(day2Summary.totalDebtCollected, 4000);
	assert.equal(day2Summary.expectedCash, 6000);

	// QR collection lowers the debt but never the expected cash; reusing its key as cash conflicts
	await db.transaction((tx) => ledgerService.charge(tx, CLIENT_ANA, 700, '99999999-9999-4999-8999-999999999994'));
	const qrPayload = { clientId: CLIENT_ANA, amount: 700, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_6, method: 'QR' };
	assert.deepEqual(await (await postDebt(qrPayload)).json(), { balance: 0 });
	assert.deepEqual(await (await postDebt(qrPayload)).json(), { balance: 0 });
	assert.equal(state.transactions.filter((t) => t.clientRequestId === REQ_6).length, 1);
	await assert.rejects(
		() => postDebt({ ...qrPayload, method: 'CASH' }),
		(err) => err.status === 409 && err.body?.code === 'IDEMPOTENCY_CONFLICT'
	);
	assert.equal((await postDebt({ ...qrPayload, method: 'ACCOUNT' })).status, 400);
	const qrSummary = await cashSessionService.getSessionSummary('LOCAL', 1);
	assert.equal(qrSummary.totalDebtQr, 700);
	assert.equal(qrSummary.totalDebtCollected, 4000);
	assert.equal(qrSummary.expectedCash, 6000);

	// Withdrawal snapshot includes debt collected (before 6000, after 5000)
	const movement = await cashSessionService.createMovement(USER_CAJERO, {
		channel: 'LOCAL',
		cajaNumber: 1,
		sessionId: SESSION_2,
		type: 'WITHDRAWAL',
		amount: 1000,
		description: 'Retiro caja',
		payee: 'Marisol'
	});
	assert.equal(movement.expectedCashBefore, 6000);
	assert.equal(movement.expectedCashAfter, 5000);

	// Close rejects stale expectedCash (before debt/withdrawal) and succeeds with exact 5000
	await assert.rejects(
		() => cashSessionService.close(USER_CAJERO, {
			channel: 'LOCAL',
			cajaNumber: 1,
			sessionId: SESSION_2,
			closingCash: 5000,
			expectedCash: 2000
		}),
		(err) => err.status === 409 && err.code === 'CASH_SESSION_CHANGED'
	);
	await cashSessionService.close(USER_CAJERO, {
		channel: 'LOCAL',
		cajaNumber: 1,
		sessionId: SESSION_2,
		closingCash: 5000,
		expectedCash: 5000
	});

	// Replay of REQ_1 AFTER Session 2 closed still returns recorded balance 0
	const lateReplay = await postDebt({ clientId: CLIENT_ANA, amount: 4000, cajaNumber: 1, sessionId: SESSION_2, clientRequestId: REQ_1 });
	assert.deepEqual(await lateReplay.json(), { balance: 0 });

	// 5. Competing collections (different clientRequestIds) + cancellation clearing debt
	state.sessions.push({
		id: SESSION_3,
		userId: USER_CAJERO,
		channel: 'LOCAL',
		cajaNumber: 1,
		status: 'OPEN',
		openingCash: '1000.00',
		closingCash: null,
		openedAt: new Date('2026-12-20T12:00:00Z'),
		closedAt: null
	});
	await db.transaction((tx) => ledgerService.charge(tx, CLIENT_LUIS, 3000, '99999999-9999-4999-8999-999999999992'));
	const results = await Promise.allSettled([
		postDebt({ clientId: CLIENT_LUIS, amount: 3000, cajaNumber: 1, sessionId: SESSION_3, clientRequestId: REQ_2 }),
		postDebt({ clientId: CLIENT_LUIS, amount: 3000, cajaNumber: 1, sessionId: SESSION_3, clientRequestId: REQ_3 })
	]);
	const fulfilled = results.filter((r) => r.status === 'fulfilled');
	const rejected = results.filter((r) => r.status === 'rejected');
	assert.equal(fulfilled.length, 1, 'solo uno de dos cobros competidores debe pasar');
	assert.equal(rejected.length, 1, 'el segundo cobro competidor debe fallar por falta de deuda');
	assert.equal(rejected[0].reason.status, 409);
	assert.equal(rejected[0].reason.body?.code, 'NO_PENDING_DEBT');
	assert.equal(await ledgerService.getBalance(CLIENT_LUIS), 0);

	// Cancellation creditNote clears debt so subsequent collection is blocked
	await db.transaction((tx) => ledgerService.charge(tx, CLIENT_ANA, 2500, '99999999-9999-4999-8999-999999999993'));
	await db.transaction((tx) => ledgerService.creditNote(tx, CLIENT_ANA, 2500, '99999999-9999-4999-8999-999999999993'));
	assert.equal(await ledgerService.getBalance(CLIENT_ANA), 0);
	await assert.rejects(
		() => postDebt({ clientId: CLIENT_ANA, amount: 2500, cajaNumber: 1, sessionId: SESSION_3, clientRequestId: REQ_4 }),
		(err) => err.status === 409 && err.body?.code === 'NO_PENDING_DEBT'
	);

	// Consumidor Final is rejected even if directly posted
	await assert.rejects(
		() => postDebt({ clientId: CLIENT_CF, amount: 100, cajaNumber: 1, sessionId: SESSION_3, clientRequestId: REQ_5 }),
		(err) => err.status === 400 && err.body?.code === 'INVALID_DEBT_CLIENT'
	);

	console.log('OK: cobros de deuda LOCAL, idempotencia, concurrencia, cierre, cancelacion y totalDebtCollected.');
} finally {
	await vite.close();
}
