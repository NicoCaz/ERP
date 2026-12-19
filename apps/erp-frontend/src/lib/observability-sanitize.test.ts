// Run: node --test src/lib/observability-sanitize.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractSafeErrorCode, sanitizeObservabilityEvent } from './observability-sanitize.ts';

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
		const out = sanitizeObservabilityEvent({ event: 'e'.repeat(500), routePattern: '/' + 'r'.repeat(500) });
		assert.equal(out.event?.length, 120);
		assert.equal(out.routePattern?.length, 120);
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
