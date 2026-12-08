// Sin framework: el repo no tiene runner. Correr con (Node >= 22.6):
//   node src/lib/cash-voucher.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	computeMovementCashSnapshot,
	formatMovementWallClock,
	voucherCode,
	voucherTitle
} from './cash-voucher.ts';

describe('computeMovementCashSnapshot', () => {
	it('computes before and after expected cash around the new movement', () => {
		const snap = computeMovementCashSnapshot({
			openingCash: 50000,
			totalCash: 195500,
			totalActiveWithdrawnAfter: 100000,
			movementAmount: 100000
		});
		assert.deepEqual(snap, {
			expectedCashBefore: 245500,
			expectedCashAfter: 145500
		});
	});

	it('accounts for previous active withdrawals in the same session', () => {
		const snap = computeMovementCashSnapshot({
			openingCash: 10000,
			totalCash: 80000,
			totalActiveWithdrawnAfter: 45000,
			movementAmount: 25000
		});
		assert.deepEqual(snap, {
			expectedCashBefore: 70000,
			expectedCashAfter: 45000
		});
	});

	it('rounds to cents without floating-point noise', () => {
		const snap = computeMovementCashSnapshot({
			openingCash: 0.1,
			totalCash: 0.2,
			totalActiveWithdrawnAfter: 0.1,
			movementAmount: 0.1
		});
		assert.deepEqual(snap, {
			expectedCashBefore: 0.3,
			expectedCashAfter: 0.2
		});
	});
});

describe('voucher formatting helpers', () => {
	it('formats short uppercase reference code from uuid', () => {
		assert.equal(voucherCode('4f9a1c2b-1234-5678-9abc-def012345678'), '#4F9A1C2B');
	});

	it('returns specific title per movement type', () => {
		assert.equal(voucherTitle('WITHDRAWAL'), 'VALE DE RETIRO');
		assert.equal(voucherTitle('SUPPLIER'), 'VALE PAGO PROVEEDOR');
		assert.equal(voucherTitle('SALARY'), 'VALE PAGO SUELDO');
	});

	it('formats naive DB wall-clock timestamp without timezone shift', () => {
		assert.equal(formatMovementWallClock('2026-12-08T15:44:00.000Z'), '08/12/2026 15:44');
	});
});
