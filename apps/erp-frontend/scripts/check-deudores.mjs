// Integration check for debtors and containers against a THROWAWAY Postgres with every migration applied.
// CHECK_DATABASE_URL=postgres://... node apps/erp-frontend/scripts/check-deudores.mjs
// Never point it at a shared or production database: it inserts and reads test rows.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const url = process.env.CHECK_DATABASE_URL;
if (!url) throw new Error('CHECK_DATABASE_URL is required (throwaway database only).');
const root = fileURLToPath(new URL('../', import.meta.url));

const vite = await createServer({
	root,
	configFile: false,
	logLevel: 'error',
	server: { middlewareMode: true },
	resolve: { alias: { $lib: `${root}src/lib` } },
	plugins: [
		{
			name: 'real-check-db',
			enforce: 'pre',
			resolveId(id) {
				if (id === './db' || id === '$lib/server/db' || id === `${root}src/lib/server/db`) return '\0check-db';
				if (id === './env' || id === '$lib/server/env' || id === `${root}src/lib/server/env`) return '\0check-env';
			},
			load(id) {
				if (id === '\0check-env') return `export const env = { JWT_SECRET: 'check-only' };`;
				if (id === '\0check-db') {
					return `
						import { drizzle } from 'drizzle-orm/postgres-js';
						import postgres from 'postgres';
						import * as schema from '${root}src/lib/server/db/schema.ts';
						export { schema };
						export const client = postgres(${JSON.stringify(url)}, { max: 10, onnotice: () => {} });
						export const db = drizzle(client, { schema });
					`;
				}
			}
		}
	]
});

const { db, schema, client } = await vite.ssrLoadModule('\0check-db');
const caja = await vite.ssrLoadModule('/src/routes/caja/api/deudores/+server.ts');
const admin = await vite.ssrLoadModule('/src/routes/api/deudores/+server.ts');
const { cashSessionService } = await vite.ssrLoadModule('/src/lib/server/cash-session.ts');
const { ledgerService } = await vite.ssrLoadModule('/src/lib/server/ledger.ts');

// --- fixtures (fake names only) ---
const suffix = randomUUID().slice(0, 8);
const [tier] = await db.insert(schema.priceTiers).values({ name: `Check ${suffix}`, isDefault: true }).returning();
await client`INSERT INTO "Client" ("name", "cuit", "priceTierId") VALUES ('Consumidor Final', '00000000000', ${tier.id}) ON CONFLICT ("cuit") DO NOTHING`;
const [cashier] = await db.insert(schema.users).values({ username: `cajero-${suffix}`, passwordHash: 'x', role: 'CAJERO_LOCAL' }).returning();
const [owner] = await db.insert(schema.users).values({ username: `admin-${suffix}`, passwordHash: 'x', role: 'ADMIN' }).returning();
const cajaNumber = 4;
await client`UPDATE "CashSession" SET "status" = 'CLOSED' WHERE "channel" = 'LOCAL' AND "cajaNumber" = ${cajaNumber} AND "status" = 'OPEN'`;
const session = await cashSessionService.open(cashier.id, { channel: 'LOCAL', openingCash: 100, cajaNumber });
const register = { sessionId: session.id, cajaNumber };

async function call(mod, method, user, { query = '', body } = {}) {
	const event = {
		url: new URL(`http://local/x${query}`),
		locals: { user: { id: user.id, username: user.username, role: user.role } },
		request: new Request('http://local/x', { method, ...(body && { body: JSON.stringify(body) }) }),
		cookies: { get: () => undefined }
	};
	try {
		const res = await mod[method](event);
		return { status: res.status, body: await res.json() };
	} catch (err) {
		if (err?.status && err?.body) return { status: err.status, body: err.body };
		throw err;
	}
}
const pos = (body) => call(caja, 'POST', cashier, { body: { ...register, ...body } });
const adm = (body) => call(admin, 'POST', owner, { body });
const req = () => randomUUID();

// 1. Quick create, sequential + concurrent idempotent replay, no silent merge.
const createReq = req();
const created = await pos({ action: 'CREATE', clientRequestId: createReq, name: `Cliente ${suffix}`, alias: `ali${suffix}` });
assert.equal(created.status, 200, JSON.stringify(created.body));
const clientId = created.body.clientId;
assert.deepEqual(await pos({ action: 'CREATE', clientRequestId: createReq, name: `Cliente ${suffix}`, alias: `ali${suffix}` }), created);
const concurrentCreateReq = req();
const [c1, c2] = await Promise.all([
	pos({ action: 'CREATE', clientRequestId: concurrentCreateReq, name: `Conc ${suffix}`, alias: `conc${suffix}` }),
	pos({ action: 'CREATE', clientRequestId: concurrentCreateReq, name: `Conc ${suffix}`, alias: `conc${suffix}` })
]);
assert.equal(c1.status, 200, JSON.stringify(c1.body));
assert.deepEqual(c2, c1);
const dup = await pos({ action: 'CREATE', clientRequestId: req(), name: ` cliente ${suffix} `, alias: `ALI${suffix}` });
assert.equal(dup.status, 409);
assert.match(dup.body.message, /Ya existe/);
const namesake = await pos({ action: 'CREATE', clientRequestId: req(), name: `Cliente ${suffix}`, alias: `otro${suffix}` });
assert.equal(namesake.status, 200);
assert.notEqual(namesake.body.clientId, clientId);
assert.equal((await pos({ action: 'CREATE', clientRequestId: createReq, name: 'Otro nombre' })).status, 409);

// 2. Search by alias (contract route and existing POS picker); empty clients show up only when searched.
const found = await call(caja, 'GET', cashier, { query: `?q=ali${suffix}` });
assert.equal(found.status, 200);
assert.deepEqual(found.body.map((d) => d.id), [clientId]);
assert.deepEqual(found.body[0], { id: clientId, name: `Cliente ${suffix}`, alias: `ali${suffix}`, phone: null, balance: 0, dueDate: null, uncollectible: false, containers: [] });
assert.equal((await call(caja, 'GET', cashier)).body.some((d) => d.id === clientId), false);
assert.deepEqual((await ledgerService.listEligibleDebts(`ali${suffix}`)).map((d) => d.id), [clientId]);

// 3. Manual charge with due date, concurrent retries post once, no cash impact.
const chargeReq = req();
const charge = { action: 'CHARGE', clientRequestId: chargeReq, clientId, amount: 1500.5, note: 'Fiado almacén', dueDate: '2026-12-01' };
const results = await Promise.all([pos(charge), pos(charge), pos(charge)]);
assert.deepEqual(results.map((r) => r.status), [200, 200, 200], JSON.stringify(results.map((r) => r.body)));
const [{ count }] = await client`SELECT count(*)::int AS count FROM "AccountTransaction" WHERE "clientRequestId" = ${chargeReq}`;
assert.equal(count, 1);
assert.equal((await pos({ ...charge, amount: 1500.51 })).status, 409);
assert.equal((await pos({ ...charge, clientRequestId: req(), amount: -5 })).status, 400);

// 4. Container loan and partial return, signed per label.
assert.equal((await pos({ action: 'CONTAINER', clientRequestId: req(), clientId, container: { kind: 'CRATE', label: 'Cajón 1L', quantity: 3 }, note: 'Presta cajones' })).status, 200);
const returnReq = req();
const ret = { action: 'CONTAINER', clientRequestId: returnReq, clientId, container: { kind: 'CRATE', label: 'Cajón 1L', quantity: -1 }, note: 'Devuelve uno' };
assert.equal((await pos(ret)).status, 200);
assert.equal((await pos(ret)).status, 200);
assert.equal((await pos({ action: 'CONTAINER', clientRequestId: req(), clientId, container: { kind: 'BOTTLE', label: 'Envase 1L', quantity: 6 }, note: 'Presta envases' })).status, 200);

// 5. Register-only rules: admin actions rejected, session required and must be the open one.
assert.equal((await pos({ action: 'ADJUST', clientRequestId: req(), clientId, amount: -10, note: 'Intento' })).status, 403);
assert.equal((await pos({ action: 'STATUS', clientRequestId: req(), clientId, uncollectible: true, dueDate: null, note: 'Intento' })).status, 403);
assert.equal((await call(caja, 'POST', cashier, { body: { action: 'CHARGE', clientRequestId: req(), clientId, amount: 1, note: 'Sin caja' } })).status, 400);
assert.equal((await pos({ action: 'CHARGE', clientRequestId: req(), clientId, amount: 1, note: 'Otra sesión', sessionId: randomUUID() })).status, 409);
assert.equal((await call(admin, 'GET', cashier)).status, 403);

// 6. Existing POS cash collection keeps working and is the only cash path.
const collected = await cashSessionService.collectDebt(cashier.id, { clientId, amount: 500.5, cajaNumber, sessionId: session.id, clientRequestId: req(), method: 'CASH' });
assert.equal(collected.balance, 1000);
const summary = await cashSessionService.getSessionSummary('LOCAL', cajaNumber);
assert.equal(summary.totalDebtCollected, 500.5);
assert.equal(summary.expectedCash, 600.5);
assert.deepEqual(summary.containerMovements, [
	{ kind: 'BOTTLE', label: 'Envase 1L', quantity: 6 },
	{ kind: 'CRATE', label: 'Cajón 1L', quantity: 2 }
]);

// 7. Admin: credit adjustment, status, import with stable key across clients.
assert.equal((await adm({ action: 'ADJUST', clientRequestId: req(), clientId, amount: -1200, note: 'Nota de crédito manual' })).status, 200);
assert.equal((await adm({ action: 'STATUS', clientRequestId: req(), clientId, uncollectible: true, dueDate: '2027-01-15', note: 'Sin contacto' })).status, 200);
const importKey = `check-${suffix}-row-2`;
const imp = { action: 'IMPORT', importKey, clientId: namesake.body.clientId, amount: 250, uncollectible: false, container: { kind: 'BOTTLE', label: 'Envase 1L', quantity: 2 }, note: 'Deudores.ods fila 2' };
assert.equal((await adm({ ...imp, clientRequestId: req() })).status, 200);
assert.equal((await adm({ ...imp, clientRequestId: req() })).status, 200, 'repeat import is a no-op');
const otherClient = await adm({ ...imp, clientRequestId: req(), clientId });
assert.equal(otherClient.status, 409);
const [{ rows }] = await client`SELECT count(*)::int AS rows FROM "AccountTransaction" WHERE "importKey" = ${importKey}`;
assert.equal(rows, 1);

// 7b. Changed payloads under an existing key conflict; exact replays stay valid after later changes.
const changedImport = await adm({ ...imp, clientRequestId: req(), container: { ...imp.container, quantity: 3 } });
assert.equal(changedImport.status, 409);
assert.equal((await adm({ ...imp, clientRequestId: req(), container: undefined })).status, 409);
assert.equal((await adm({ ...imp, clientRequestId: req(), uncollectible: true })).status, 409);
const statusReq = req();
const status = { action: 'STATUS', clientRequestId: statusReq, clientId: namesake.body.clientId, uncollectible: false, dueDate: '2027-02-01', note: 'Promete pagar' };
assert.equal((await adm(status)).status, 200);
assert.equal((await adm({ ...status, uncollectible: true })).status, 409);
assert.equal((await adm({ ...status, dueDate: null })).status, 409);
assert.equal((await adm({ action: 'STATUS', clientRequestId: req(), clientId: namesake.body.clientId, uncollectible: true, dueDate: null, note: 'Cambió' })).status, 200);
assert.equal((await adm(status)).status, 200, 'exact replay after a later status change');
assert.equal((await pos({ ...charge, dueDate: '2026-12-02' })).status, 409);
assert.equal((await pos({ ...charge, note: 'Otra nota' })).status, 409);
assert.equal((await pos({ action: 'CREATE', clientRequestId: createReq, name: `Cliente ${suffix}`, alias: `ali${suffix}`, phone: '111' })).status, 409);
assert.equal((await pos({ action: 'CREATE', clientRequestId: createReq, name: `Cliente ${suffix}`, alias: `ali${suffix}` })).status, 200);
const collectReq = req();
await cashSessionService.collectDebt(cashier.id, { clientId: namesake.body.clientId, amount: 1, cajaNumber, sessionId: session.id, clientRequestId: collectReq, method: 'CASH' });
assert.equal((await pos({ action: 'CHARGE', clientRequestId: collectReq, clientId: namesake.body.clientId, amount: 1, note: 'Reusa clave' })).status, 409);
const overflow = await adm({ action: 'ADJUST', clientRequestId: req(), clientId: namesake.body.clientId, amount: 9_999_999_999.99, note: 'Desborde' });
assert.equal(overflow.status, 400);
assert.match(overflow.body.message, /máximo/);
const [{ imports }] = await client`SELECT count(*)::int AS imports FROM "ContainerMovement" WHERE "importKey" = ${importKey}`;
assert.equal(imports, 1);

// 8. Detail: balance, status, containers, audited timeline with operators and register.
const detail = await call(admin, 'GET', owner, { query: `?clientId=${clientId}` });
assert.equal(detail.status, 200);
assert.deepEqual(
	{ ...detail.body.client, containers: undefined },
	{ id: clientId, name: `Cliente ${suffix}`, alias: `ali${suffix}`, phone: null, balance: -200, dueDate: '2027-01-15', uncollectible: true, containers: undefined }
);
assert.deepEqual(detail.body.client.containers, summary.containerMovements);
const history = detail.body.history;
assert.equal(history.length, 7);
assert.deepEqual(history.map((e) => e.amount).filter((a) => a !== 0).sort((a, b) => a - b), [-1200, -500.5, 1500.5]);
const chargeEvent = history.find((e) => e.amount === 1500.5);
assert.equal(chargeEvent.operator, cashier.username);
assert.equal(chargeEvent.cajaNumber, cajaNumber);
assert.equal(chargeEvent.note, 'Fiado almacén');
const adjust = history.find((e) => e.amount === -1200);
assert.equal(adjust.operator, owner.username);
assert.equal(adjust.cajaNumber, null);
assert.match(history.find((e) => e.note.startsWith('Estado:')).note, /Incobrable, vence 2027-01-15/);
assert.deepEqual(history.find((e) => e.container?.quantity === -1).container, { kind: 'CRATE', label: 'Cajón 1L', quantity: -1 });
assert.ok(history.every((e, i) => i === 0 || history[i - 1].createdAt >= e.createdAt), 'newest first');
const list = (await call(caja, 'GET', cashier)).body;
assert.ok(list.some((d) => d.id === clientId && d.uncollectible), 'status-only and credit customers stay listed');
assert.equal((await call(caja, 'GET', cashier, { query: '?clientId=nope' })).status, 404);

// 9. Checkout on account records operator and register in the same ledger.
const { posService } = await vite.ssrLoadModule('/src/lib/server/pos.ts');
const sale = await posService.createSale(cashier.id, {
	items: [{ variableSku: 'QUESO-SUELTO', quantity: 1, unitPrice: 300 }],
	payments: [{ method: 'ACCOUNT', amount: 300 }],
	cajaNumber,
	clientId,
	clientRequestId: req()
});
const [saleEntry] = await client`SELECT "userId", "cashSessionId", "amount"::text AS amount, "balance"::text AS balance FROM "AccountTransaction" WHERE "orderId" = ${sale.id}`;
assert.deepEqual(saleEntry, { userId: cashier.id, cashSessionId: session.id, amount: '300.00', balance: '100.00' });
assert.equal((await cashSessionService.getSessionSummary('LOCAL', cajaNumber)).expectedCash, 601.5, 'credit sale adds no cash');

// 9b. QR collection lowers the debt, stays out of the expected cash and shows apart in every report.
await client`UPDATE "AccountTransaction" SET "paymentMethod" = NULL WHERE "clientRequestId" = ${collectReq}`; // collected before the column existed
const { reportsService } = await vite.ssrLoadModule('/src/lib/server/reports.ts');
const { todayInArgentina } = await vite.ssrLoadModule('/src/lib/pos-invoicing.js');
const { loadDaySummary } = await vite.ssrLoadModule('/src/lib/server/day-summary.ts');
const dayTotals = async () => {
	const report = (await reportsService.getDailySalesBreakdown(todayInArgentina())).cajas.find((c) => c.key === `CAJA_${cajaNumber}`).session;
	const day = await loadDaySummary(new URL('http://localhost/caja/resumen'), `CAJA_${cajaNumber}`);
	return [report.totalDebtCollected, report.totalDebtQr, report.expectedCash, day.totalDebtCollected, day.totalDebtQr];
};
const before = await dayTotals();
const qrCollected = await cashSessionService.collectDebt(cashier.id, { clientId, amount: 100, cajaNumber, sessionId: session.id, clientRequestId: req(), method: 'QR' });
assert.equal(qrCollected.balance, 0);
const withQr = await cashSessionService.getSessionSummary('LOCAL', cajaNumber);
assert.deepEqual([withQr.totalDebtCollected, withQr.totalDebtQr, withQr.expectedCash], [501.5, 100, 601.5]);
assert.deepEqual((await dayTotals()).map((v, i) => Math.round((v - before[i]) * 100) / 100), [0, 100, 0, 0, 100]);

// 10. Closed register refuses new POS actions but replays a finished one.
await cashSessionService.close(cashier.id, { channel: 'LOCAL', cajaNumber, closingCash: 601.5, sessionId: session.id });
assert.equal((await pos({ action: 'CHARGE', clientRequestId: req(), clientId, amount: 1, note: 'Caja cerrada' })).status, 409);
assert.equal((await pos(charge)).status, 200);

// Replay an opening balance and bottles through the review form's actual payload.
const { parseSemicolonCsv, executeRowImport } = await vite.ssrLoadModule('/src/lib/deudores-import.ts');
const [row] = parseSemicolonCsv('Prueba ' + suffix + ';3200').rows;
Object.assign(row, {
	clientMode: 'create', newClientName: row.sourceName, includeContainer: true,
	containerKind: 'BOTTLE', containerLabel: 'Retornable', containerQtyInput: '2', containerDirection: 'DEBT'
});
const submit = async (action) => {
	const result = await adm(action);
	assert.equal(result.status, 200, JSON.stringify(result.body));
	return { ok: true, status: result.status, clientId: result.body.clientId };
};
await executeRowImport(row, submit, req);
assert.ok(row.linkedClientId);
const retry = { ...row, status: 'pending', importRequestId: null };
assert.equal((await executeRowImport(retry, submit, req)).status, 'imported');
const importedDetail = (await call(admin, 'GET', owner, { query: '?clientId=' + row.linkedClientId })).body;
assert.equal(importedDetail.client.balance, 3200);
assert.equal(importedDetail.client.containers[0].quantity, 2);
console.log('check-deudores: OK');
await client.end();
await vite.close();
