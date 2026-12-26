// Asks for every route as anonymous and as each role, and checks who gets in.
//   pnpm build && DATABASE_URL=<local, migrated and seeded> SEED_ADMIN_PASSWORD=... node scripts/access-check.mjs
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import jwt from 'jsonwebtoken';
import { JWT_SECRET, sql, startApp } from './local-app.mjs';

const ADMINS = ['PROPIETARIO', 'ADMIN'];
const LOCAL = [...ADMINS, 'CAJERO_LOCAL'];
const DISTRIBUTOR = [...ADMINS, 'CAJERO_DISTRIBUIDORA'];
const CAJA = [...LOCAL, 'CAJERO_DISTRIBUIDORA'];
const EVERYONE = ['anonymous', ...CAJA];

// A register endpoint missing here fails the check: decide who may use it.
const CAJA_API = {
	'cash-sessions/close': LOCAL, // body below: LOCAL register
	'cash-sessions/movements': LOCAL,
	'cash-sessions/movements/[id]/cancel': LOCAL,
	'cash-sessions/summary': LOCAL,
	'client-errors': CAJA,
	deudores: LOCAL,
	orders: DISTRIBUTOR,
	'orders/products/search': CAJA,
	'pos/day-report': LOCAL,
	'pos/debts': LOCAL,
	'pos/products': CAJA,
	'pos/sales': LOCAL,
	'price-signs': CAJA
};
const PUBLIC = ['/login', '/logout', '/caja/login', '/caja/logout', '/api/public/catalogo'];

function allowedRoles(path) {
	if (PUBLIC.includes(path)) return EVERYONE;
	if (path === '/ventas/pedidos/nuevo') return ['PROPIETARIO'];
	if (path === '/caja/presupuestos') return CAJA;
	if (path.startsWith('/caja/api/')) {
		const roles = CAJA_API[path.slice('/caja/api/'.length)];
		assert.ok(roles, `${path} is new: add it to CAJA_API in access-check.mjs`);
		return roles;
	}
	if (/^\/caja\/distribuidora(\/|$)/.test(path)) return DISTRIBUTOR;
	if (/^\/caja(\/|$)/.test(path)) return LOCAL;
	return ADMINS; // the back office, and anything new until someone decides otherwise
}

const routes = readdirSync('src/routes', { recursive: true })
	.filter((file) => /(^|\/)(\+page\.svelte|\+server\.ts)$/.test(file))
	.flatMap((file) => {
		const path = '/' + file.split('/').slice(0, -1).filter((s) => !s.startsWith('(')).join('/');
		if (file.endsWith('.svelte')) return [{ path, method: 'GET' }];
		const source = readFileSync(`src/routes/${file}`, 'utf8');
		return [...source.matchAll(/export const (GET|POST|PUT|PATCH|DELETE)\b/g)].map(([, method]) => ({ path, method, endpoint: true }));
	});
assert.ok(routes.length > 50, 'routes not found');

const { base, form, login, stop } = await startApp(55302);
const failed = [];
const check = (ok, text) => ok || failed.push(text);

try {
	// One user per role, all with the seeded password.
	const cookies = { anonymous: '' };
	const tag = randomUUID().slice(0, 8);
	for (const role of CAJA) {
		await sql`INSERT INTO "User" (username, "passwordHash", role) SELECT ${`${role}-${tag}`}, "passwordHash", ${role}::"UserRole" FROM "User" WHERE username = 'marisol'`;
		cookies[role] = await login('/caja/login', `${role}-${tag}`);
	}
	const [session] = await sql`SELECT id FROM "CashSession" WHERE status = 'OPEN' AND channel = 'LOCAL' LIMIT 1`;
	if (!session) await form('/caja?/open', { openingCash: '1000', cajaNumber: '1' }, cookies.CAJERO_LOCAL);
	const movement = await fetch(`${base}/caja/api/cash-sessions/movements`, {
		method: 'POST',
		headers: { origin: base, cookie: cookies.CAJERO_LOCAL, 'content-type': 'application/json' },
		body: JSON.stringify({ channel: 'LOCAL', type: 'WITHDRAWAL', amount: 1, description: tag, payee: 'Test', cajaNumber: 1 })
	}).then((r) => r.json());
	assert.ok(movement.id, 'test movement');

	const request = (url, method, cookie) =>
		fetch(base + url, {
			method,
			redirect: 'manual',
			headers: { origin: base, cookie, 'content-type': 'application/json' },
			// Valid enough to reach the role check, never enough to write: amount 0 is rejected.
			body: method === 'GET' ? undefined : JSON.stringify({ channel: 'LOCAL', type: 'WITHDRAWAL', amount: 0, cajaNumber: 1, closingCash: 0, sessionId: '00000000-0000-4000-8000-000000000000' })
		});
	// Denied: 401 or 403, or a page redirect. Never a redirect from an API: fetch follows it and reads the login page as a success.
	const isDenied = (res, isApi) => res.status === 401 || res.status === 403 || (!isApi && res.status === 303);

	let requests = 0;
	for (const { path, method, endpoint } of routes) {
		if (path === '/mayorista' || path.endsWith('/logout')) continue; // the first is checked below: it has its own key
		const isApi = Boolean(endpoint) && /^(\/caja)?\/api\//.test(path);
		const allowed = allowedRoles(path);
		const id = path.includes('movements') ? movement.id : randomUUID();
		const query = /\/(summary|sales)$/.test(path) ? '?channel=LOCAL' : '';
		const hex = (_, letter) => `/%${letter.charCodeAt(0).toString(16)}`;
		// The router decodes the path, so an encoded letter reaches the same page: first and last segments.
		const [plain, ...encoded] = [path, path.replace(/^\/([a-z])/, hex), path.replace(/\/([a-z])(?=[a-z-]*(\/\[id\].*)?$)/, hex)].map(
			(url) => url.replace('[id]', id) + query
		);
		for (const role of EVERYONE) {
			for (const url of new Set([plain, ...encoded])) {
				if (allowed.includes(role)) {
					// A cancelled movement cannot be cancelled again.
					if (url !== plain || (role !== 'PROPIETARIO' && path.includes('cancel'))) continue;
					const res = await request(url, method, cookies[role]);
					// An unknown id goes back to its list: only the login page means "kept out".
					const keptOut = [401, 403].includes(res.status) || /login|no_access/.test(res.headers.get('location') ?? '');
					const missing = res.status === 405 || (res.status === 404 && !path.includes('[id]'));
					check(!keptOut && !missing && res.status < 500, `${role} should enter ${method} ${path}: ${res.status}`);
				} else {
					const res = await request(url, method, cookies[role]);
					check(isDenied(res, isApi), `${role} should NOT enter ${method} ${url.replace(/[0-9a-f-]{36}/, '[id]')}: ${res.status} ${res.headers.get('location') ?? ''}`);
				}
				requests++;
			}
		}
	}
	for (const path of ['/logout', '/caja/logout']) {
		check(/\/login$/.test((await request(path, 'GET', '')).headers.get('location') ?? ''), `${path} should end at the login page`);
	}
	for (const role of EVERYONE) {
		const { status } = await request('/mayorista', 'GET', cookies[role]);
		check(status === (ADMINS.includes(role) ? 200 : 403), `${role} at /mayorista without the key: ${status}`);
	}

	// Sessions that must stop working at once.
	const enters = async (cookie) => (await request('/', 'GET', cookie)).status === 200;
	const [owner] = await sql`SELECT id, "tokenVersion" tv FROM "User" WHERE username = 'marisol'`;
	const token = (secret, expiresIn, tv = owner.tv) => `jwt=${jwt.sign({ sub: owner.id, tv }, secret, { expiresIn })}`;
	check(await enters(token(JWT_SECRET, 60)), 'a valid token should enter');
	check(!(await enters(token(JWT_SECRET, -60))), 'an expired token enters');
	check(!(await enters(token('another-secret', 60))), 'a token with another signature enters');
	check(!(await enters(token(JWT_SECRET, 60, owner.tv + 1))), 'a token of another version enters');

	const [{ id }] = await sql`SELECT id FROM "User" WHERE username = ${`ADMIN-${tag}`}`;
	const steps = [
		['a password change', () => form('/usuarios?/password', { id, password: process.env.SEED_ADMIN_PASSWORD }, cookies.PROPIETARIO)],
		['a role change', () => form('/usuarios?/role', { id, role: 'CAJERO_LOCAL' }, cookies.PROPIETARIO)],
		['a deactivation', () => form('/usuarios?/toggle', { id, isActive: 'false' }, cookies.PROPIETARIO)]
	];
	for (const [name, change] of steps) {
		await sql`UPDATE "User" SET role = 'ADMIN', "isActive" = true WHERE id = ${id}`;
		const cookie = await login('/login', `ADMIN-${tag}`);
		check(await enters(cookie), `the session should work before ${name}`);
		await change();
		check(!(await enters(cookie)), `the session still works after ${name}`);
	}
	await sql`UPDATE "User" SET "isActive" = false WHERE username LIKE ${`%-${tag}`}`;

	console.log(`${routes.length} routes, ${requests} requests, ${failed.length} failures`);
	assert.deepEqual(failed, []);
} finally {
	await stop();
}
