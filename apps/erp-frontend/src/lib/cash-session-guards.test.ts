// Run: node --test src/lib/cash-session-guards.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasExpectedCashChanged, isUniqueConstraintViolation, isValidCashAmount, parseCajaNumber } from './cash-session-guards.ts';

describe('parseCajaNumber', () => {
	it('accepts LOCAL registers 1..4 as numbers or numeric strings', () => {
		for (const n of [1, 2, 3, 4]) assert.equal(parseCajaNumber(n, 'LOCAL'), n);
		assert.equal(parseCajaNumber('3', 'LOCAL'), 3);
	});

	it('rejects out-of-range, decimal and non-numeric LOCAL values', () => {
		for (const raw of [0, 5, -1, 1.5, '2.5', 'abc', '', null, undefined, NaN, Infinity]) {
			assert.equal(parseCajaNumber(raw, 'LOCAL'), null, String(raw));
		}
	});

	it('always returns 1 for DISTRIBUIDORA', () => {
		for (const raw of [1, 3, 9, 'x', null, undefined]) assert.equal(parseCajaNumber(raw, 'DISTRIBUIDORA'), 1);
	});
});

describe('isValidCashAmount', () => {
	it('accepts zero only when not positive-only, and whole cents up to the max', () => {
		assert.equal(isValidCashAmount(0), true);
		assert.equal(isValidCashAmount(0, true), false);
		assert.equal(isValidCashAmount(10.05, true), true);
		assert.equal(isValidCashAmount(9_999_999_999.99), true);
	});

	it('rejects negatives, fractions of a cent, overflow and non-numbers', () => {
		for (const v of [-0.01, 1.005, 10_000_000_000, NaN, Infinity, '10']) assert.equal(isValidCashAmount(v), false, String(v));
	});

	it('rejects positive amounts that round to zero cents', () => {
		assert.equal(isValidCashAmount(1e-7, true), false);
		assert.equal(isValidCashAmount(0.01, true), true);
	});
});

describe('hasExpectedCashChanged', () => {
	it('ignores float noise below one cent', () => {
		assert.equal(hasExpectedCashChanged(0.1 + 0.2, 0.3), false);
		assert.equal(hasExpectedCashChanged(1500, 1500), false);
	});

	it('detects a one-cent difference either way', () => {
		assert.equal(hasExpectedCashChanged(1500.01, 1500), true);
		assert.equal(hasExpectedCashChanged(1500, 1500.01), true);
	});
});

describe('isUniqueConstraintViolation', () => {
	const name = 'CashSession_open_channel_caja_key';

	it('matches 23505 with the exact constraint on the error or its cause', () => {
		assert.equal(isUniqueConstraintViolation({ code: '23505', constraint_name: name }, name), true);
		assert.equal(isUniqueConstraintViolation({ code: '23505', constraint: name }, name), true);
		assert.equal(isUniqueConstraintViolation({ cause: { code: '23505', constraint_name: name } }, name), true);
		assert.equal(
			isUniqueConstraintViolation({ code: '23505', message: `duplicate key value violates unique constraint "${name}"` }, name),
			true
		);
	});

	it('rejects other constraints, other codes and non-errors', () => {
		assert.equal(isUniqueConstraintViolation({ code: '23505', constraint_name: 'Order_clientRequestId_key' }, name), false);
		assert.equal(isUniqueConstraintViolation({ code: '23505', message: `"${name}_other"` }, name), false);
		assert.equal(isUniqueConstraintViolation({ code: '23503', constraint_name: name }, name), false);
		assert.equal(isUniqueConstraintViolation({ cause: { code: '40001', constraint_name: name } }, name), false);
		assert.equal(isUniqueConstraintViolation(null, name), false);
		assert.equal(isUniqueConstraintViolation('23505', name), false);
	});
});
