// Run: node --test src/lib/observability-sanitize.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
	ALLOWED_ROUTE_PATTERNS,
	extractSafeErrorCode,
	sanitizeClientErrorCode,
	sanitizeClientRoutePattern,
	sanitizeObservabilityEvent
} from './observability-sanitize.ts';

describe('sanitizeObservabilityEvent', () => {
	it('keeps allowlisted fields and drops everything else', () => {
		const out = sanitizeObservabilityEvent({
			level: 'error',
			source: 'server',
			event: 'unhandled_error',
			routePattern: '/caja/api/pos/sales',
			method: 'POST',
			status: 500,
			durationMs: 12.6,
			errorCode: '23505',
			cookie: 'jwt=secret',
			authorization: 'Bearer abc',
			token: 'abc',
			body: { cuit: '20123456789', password: 'x' },
			sql: 'SELECT * FROM "User"',
			receiptImageBase64: 'iVBORw0KGgo='
		});
		assert.deepEqual(out, {
			level: 'error',
			source: 'server',
			event: 'unhandled_error',
			routePattern: '/caja/api/pos/sales',
			method: 'POST',
			status: 500,
			durationMs: 13,
			errorCode: '23505'
		});
	});

	it('strips query strings and fragments from routePattern', () => {
		assert.equal(sanitizeObservabilityEvent({ routePattern: '/mayorista?key=secret#x' }).routePattern, '/mayorista');
	});

	it('caps strings at 120 characters', () => {
		assert.equal(sanitizeObservabilityEvent({ event: 'e'.repeat(500) }).event?.length, 120);
	});

	it('maps any routePattern that is not a known route id to unmatched, for every source', () => {
		for (const source of ['server', 'client', 'db', 'arca']) {
			assert.equal(sanitizeObservabilityEvent({ source, routePattern: '/clients/demo@example.invalid' }).routePattern, 'unmatched');
		}
		assert.equal(sanitizeObservabilityEvent({ routePattern: '/' + 'r'.repeat(500) }).routePattern, 'unmatched');
	});

	it('keeps known route ids and client codes, replaces free client codes', () => {
		assert.deepEqual(
			sanitizeObservabilityEvent({ source: 'client', routePattern: '/(app)/clientes/[id]', errorCode: 'TypeError' }),
			{ source: 'client', routePattern: '/(app)/clientes/[id]', errorCode: 'TypeError' }
		);
		assert.equal(sanitizeObservabilityEvent({ source: 'client', errorCode: '20123456789' }).errorCode, 'CLIENT_ERROR');
		// Server codes (SQLSTATE, BusinessError) are not restricted to the client list.
		assert.equal(sanitizeObservabilityEvent({ source: 'server', errorCode: '23505' }).errorCode, '23505');
	});

	it('drops invalid enum values and non-finite numbers', () => {
		assert.deepEqual(sanitizeObservabilityEvent({ level: 'debug', source: 'browser', status: NaN, durationMs: '5' }), {});
		assert.deepEqual(sanitizeObservabilityEvent(null), {});
	});
});

describe('extractSafeErrorCode', () => {
	it('returns a BusinessError-like code', () => {
		const err = Object.assign(new Error('Ya hay una sesión abierta'), { status: 409, code: 'CASH_SESSION_ALREADY_OPEN' });
		assert.equal(extractSafeErrorCode(err), 'CASH_SESSION_ALREADY_OPEN');
	});

	it('returns a Postgres SQLSTATE from the error or its cause', () => {
		assert.equal(extractSafeErrorCode({ code: '23505' }), '23505');
		assert.equal(extractSafeErrorCode(new Error('query failed', { cause: { code: '40P01' } })), '40P01');
	});

	it('falls back to the error name for a plain error', () => {
		assert.equal(extractSafeErrorCode(new TypeError('x is undefined')), 'TypeError');
	});

	it('never returns unsafe text', () => {
		assert.equal(extractSafeErrorCode({ code: 'duplicate key "User_pkey"', name: 'bad name with spaces' }), 'UNKNOWN_ERROR');
		assert.equal(extractSafeErrorCode('boom'), 'UNKNOWN_ERROR');
		assert.equal(extractSafeErrorCode(undefined), 'UNKNOWN_ERROR');
	});
});

describe('client sanitizers', () => {
	it('sanitizeClientRoutePattern keeps only known route ids', () => {
		assert.equal(sanitizeClientRoutePattern('/clients/demo@example.invalid'), 'unmatched');
		assert.equal(sanitizeClientRoutePattern('/(app)/clientes/[id]'), '/(app)/clientes/[id]');
		assert.equal(sanitizeClientRoutePattern(undefined), 'unmatched');
	});

	it('sanitizeClientErrorCode keeps only the closed client list', () => {
		assert.equal(sanitizeClientErrorCode('20123456789'), 'CLIENT_ERROR');
		assert.equal(sanitizeClientErrorCode('TypeError'), 'TypeError');
		assert.equal(sanitizeClientErrorCode('CLIENT_HTTP_5XX'), 'CLIENT_HTTP_5XX');
		assert.equal(sanitizeClientErrorCode(42), 'CLIENT_ERROR');
	});

	it('ALLOWED_ROUTE_PATTERNS lists every route under src/routes', () => {
		const routesDir = fileURLToPath(new URL('../routes', import.meta.url));
		const routeFile = /^\+(page\.svelte|page\.ts|page\.server\.ts|server\.ts)$/;
		const ids = new Set(
			readdirSync(routesDir, { recursive: true, encoding: 'utf8' })
				.filter((f) => routeFile.test(f.split(/[\\/]/).pop() ?? ''))
				.map((f) => '/' + f.split(/[\\/]/).slice(0, -1).join('/'))
		);
		for (const id of ids) assert.ok(ALLOWED_ROUTE_PATTERNS.has(id), `missing route id ${id}`);
	});
});
