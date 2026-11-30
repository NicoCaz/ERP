// Sin framework: el repo no tiene runner. Correr con (Node >= 22.6):
//   node src/lib/pos-cash.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { cashStatus } from './pos-cash.ts';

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
