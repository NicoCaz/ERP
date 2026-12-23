// Sends every money or stock write several times at once and checks that it is saved once.
//   pnpm build && DATABASE_URL=<local, migrated and seeded> SEED_ADMIN_PASSWORD=... node scripts/double-submit-check.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import postgres from 'postgres';

const { DATABASE_URL, SEED_ADMIN_PASSWORD: password } = process.env;
// It writes test data: never point it at a real database.
assert.ok(['localhost', '127.0.0.1'].includes(new URL(DATABASE_URL).hostname), 'local database only');

const PORT = '55300';
const base = `http://127.0.0.1:${PORT}`;
const sql = postgres(DATABASE_URL, { max: 1 });
const app = spawn('node', ['build/index.js'], {
	env: { ...process.env, NODE_ENV: 'production', HOST: '127.0.0.1', PORT, ORIGIN: base, JWT_SECRET: 'double-submit-check-secret' },
	stdio: ['ignore', 'ignore', 'inherit']
});

const form = (path, fields, cookie = '') =>
	fetch(base + path, {
		method: 'POST',
		headers: { origin: base, cookie, accept: 'application/json', 'x-sveltekit-action': 'true' },
		body: new URLSearchParams(fields)
	});
const login = async (path, username) => {
	const res = await form(path, { username, password });
	const cookie = res.headers.get('set-cookie')?.split(';')[0];
	assert.ok(cookie, `login ${username}`);
	return cookie;
};
const count = async (query) => Number((await query)[0].n);

try {
	for (let i = 0; ; i++) {
		if (await fetch(`${base}/login`).then((r) => r.ok, () => false)) break;
		assert.ok(i < 100, 'the app did not start');
		await new Promise((r) => setTimeout(r, 100));
	}
	const admin = await login('/login', 'marisol');
	const cashier = await login('/caja/login', 'cajero1');

	const tag = `check-${randomUUID().slice(0, 8)}`;
	const [tier] = await sql`SELECT id FROM "PriceTier" WHERE name = 'Mayorista'`;
	const [category] = await sql`INSERT INTO "Category" (name) VALUES (${tag}) RETURNING id`;
	const [product] = await sql`INSERT INTO "Product" (sku, name, "categoryId") VALUES (${tag}, ${tag}, ${category.id}) RETURNING id`;
	await sql`INSERT INTO "ProductPrice" ("productId", "priceTierId", price) VALUES (${product.id}, ${tier.id}, 100)`;
	await sql`INSERT INTO "Inventory" ("productId", quantity) VALUES (${product.id}, 100)`;
	const [client] = await sql`INSERT INTO "Client" (name, "priceTierId") VALUES (${tag}, ${tier.id}) RETURNING id`;
	await form('/caja?/open', { openingCash: '1000', cajaNumber: '1' }, cashier);

	const movements = (type) => count(sql`SELECT count(*) n FROM "StockMovement" WHERE "productId" = ${product.id} AND type = ${type}`);
	const line = { productId: product.id, quantity: 5 };
	const cases = {
		expense: [
			(submitKey) => form('/gastos?/create', { submitKey, category: 'FUEL', amount: '10', description: tag }, admin),
			() => count(sql`SELECT count(*) n FROM "Expense" WHERE description = ${tag}`)
		],
		'client payment': [
			(submitKey) => form(`/clientes/${client.id}?/registerPayment`, { submitKey, amount: '10' }, admin),
			() => count(sql`SELECT count(*) n FROM "AccountTransaction" WHERE "clientId" = ${client.id} AND type = 'PAYMENT'`)
		],
		purchase: [
			(submitKey) => form('/inventario/compras/nuevo', { submitKey, repeat: 'yes', reference: tag, items: JSON.stringify([{ ...line, unitCost: 10 }]) }, admin),
			() => movements('PURCHASE')
		],
		'stock adjustment': [
			(submitKey) => form('/inventario/ajuste', { submitKey, productId: product.id, direction: 'OUT', quantity: '2', reference: tag, avgCost: '' }, admin),
			() => movements('ADJUSTMENT')
		],
		order: [
			(submitKey) => form('/ventas/pedidos/nuevo', { submitKey, clientId: client.id, cartJson: JSON.stringify([{ ...line, unitPrice: 100 }]), paymentMethod: 'CASH', status: 'CONFIRMED', quoteId: '' }, admin),
			() => count(sql`SELECT count(*) n FROM "Order" WHERE "clientId" = ${client.id}`)
		],
		'cash withdrawal': [
			(submitKey) => fetch(`${base}/caja/api/cash-sessions/movements`, {
				method: 'POST',
				headers: { origin: base, cookie: cashier, 'content-type': 'application/json' },
				body: JSON.stringify({ submitKey, channel: 'LOCAL', type: 'WITHDRAWAL', amount: 10, description: tag, payee: 'Test', cajaNumber: 1 })
			}),
			() => count(sql`SELECT count(*) n FROM "CashMovement" WHERE description = ${tag}`)
		]
	};

	const failed = [];
	for (const [name, [send, saved]] of Object.entries(cases)) {
		const key = randomUUID();
		await Promise.all(Array.from({ length: 5 }, () => send(key)));
		await send(key); // late retry
		const once = await saved();
		await send(randomUUID()); // a new submit with the same data is legitimate
		const twice = await saved();
		const ok = once === 1 && twice === 2;
		if (!ok) failed.push(name);
		console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}: 6 repeated submits saved ${once}, a new one makes ${twice}`);
	}
	assert.deepEqual(failed, []);
} finally {
	app.kill();
	await sql.end();
}
