// Sin framework: el repo no tiene runner. Correr con (Node >= 22.6):
//   node src/lib/pos-cash.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	cashStatus,
	computeCardSurcharge,
	parseOptionalSurchargePercent
} from './pos-cash.ts';

describe('parseOptionalSurchargePercent', () => {
	it('returns 0 and valid when toggle is off regardless of input text', () => {
		assert.deepEqual(parseOptionalSurchargePercent(false, ''), { valid: true, percent: 0 });
		assert.deepEqual(parseOptionalSurchargePercent(false, '10'), { valid: true, percent: 0 });
	});

	it('accepts 5, 10, 15, decimals, and 0..100 when toggle is on', () => {
		assert.deepEqual(parseOptionalSurchargePercent(true, '5'), { valid: true, percent: 5 });
		assert.deepEqual(parseOptionalSurchargePercent(true, '10'), { valid: true, percent: 10 });
		assert.deepEqual(parseOptionalSurchargePercent(true, '15'), { valid: true, percent: 15 });
		assert.deepEqual(parseOptionalSurchargePercent(true, '7.5'), { valid: true, percent: 7.5 });
	});

	it('marks empty, negative, >100 or non-numeric input invalid when toggle is on', () => {
		assert.deepEqual(parseOptionalSurchargePercent(true, ''), { valid: false, percent: 0 });
		assert.deepEqual(parseOptionalSurchargePercent(true, '-5'), { valid: false, percent: 0 });
		assert.deepEqual(parseOptionalSurchargePercent(true, '120'), { valid: false, percent: 0 });
		assert.deepEqual(parseOptionalSurchargePercent(true, 'abc'), { valid: false, percent: 0 });
	});
});

describe('computeCardSurcharge', () => {
	it('returns 0 when optional toggle is off (default)', () => {
		assert.equal(computeCardSurcharge(4000, 10, false), 0);
	});

	it('computes rounded surcharge on card portion when toggle is on', () => {
		assert.equal(computeCardSurcharge(4000, 10, true), 400);
		assert.equal(computeCardSurcharge(3333.33, 10, true), 333.33);
	});

	it('returns 0 when card amount or configured percent is 0 or negative', () => {
		assert.equal(computeCardSurcharge(0, 10, true), 0);
		assert.equal(computeCardSurcharge(4000, 0, true), 0);
	});
});

describe('cashStatus', () => {
	it('empty field asks for the amount', () => {
		assert.deepEqual(cashStatus('', 17580), { kind: 'empty', amount: 0 });
		assert.deepEqual(cashStatus('   ', 17580), { kind: 'empty', amount: 0 });
	});

	it('non-numeric input counts as empty', () => {
		assert.deepEqual(cashStatus('abc', 17580), { kind: 'empty', amount: 0 });
	});

	it('pays more: change = paid - total', () => {
		assert.deepEqual(cashStatus('20000', 17580), { kind: 'change', amount: 2420 });
	});

	it('pays exact: no change', () => {
		assert.deepEqual(cashStatus('17580', 17580), { kind: 'exact', amount: 0 });
	});

	it('float noise under a cent counts as exact', () => {
		assert.deepEqual(cashStatus('0.3', 0.1 + 0.2), { kind: 'exact', amount: 0 });
	});

	it('pays less: reports missing amount', () => {
		assert.deepEqual(cashStatus('15000', 17580), { kind: 'short', amount: 2580 });
	});
});
