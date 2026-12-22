// Correr: node --test src/lib/pos-debt.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	CONSUMIDOR_FINAL_CUIT,
	computeSessionExpectedCash,
	isEligibleDebtClient,
	matchesDebtCollectionReplay,
	validateDebtCollectionAmount
} from './pos-debt.ts';

describe('isEligibleDebtClient', () => {
	it('accepts active identified customers with or without CUIT', () => {
		assert.equal(isEligibleDebtClient({ isActive: true, cuit: '20123456789' }), true);
		assert.equal(isEligibleDebtClient({ isActive: true, cuit: null }), true);
		assert.equal(isEligibleDebtClient({ isActive: true }), true);
	});

	it('rejects Consumidor Final and inactive customers', () => {
		assert.equal(isEligibleDebtClient({ isActive: true, cuit: CONSUMIDOR_FINAL_CUIT }), false);
		assert.equal(isEligibleDebtClient({ isActive: false, cuit: '20123456789' }), false);
		assert.equal(isEligibleDebtClient({ isActive: false, cuit: null }), false);
	});
});

describe('validateDebtCollectionAmount', () => {
	it('accepts partial and full payments in exact cents', () => {
		assert.deepEqual(validateDebtCollectionAmount(1500.25, 4000), {
			ok: true,
			amountCents: 150025,
			balanceCents: 400000,
			nextBalance: 2499.75
		});
		assert.deepEqual(validateDebtCollectionAmount(4000, 4000), {
			ok: true,
			amountCents: 400000,
			balanceCents: 400000,
			nextBalance: 0
		});
	});

	it('avoids floating point drift on cent arithmetic', () => {
		const res = validateDebtCollectionAmount(0.1, 0.3);
		assert.equal(res.ok, true);
		if (res.ok) assert.equal(res.nextBalance, 0.2);
	});

	it('rejects non-positive, fractional-cent or non-numeric amounts', () => {
		for (const bad of [0, -10, 1.005, 1e-7, NaN, Infinity, '100']) {
			const res = validateDebtCollectionAmount(bad, 4000);
			assert.equal(res.ok, false, String(bad));
			if (!res.ok) {
				assert.equal(res.status, 400);
				assert.equal(res.code, 'INVALID_DEBT_PAYMENT_AMOUNT');
			}
		}
	});

	it('rejects zero or negative debt balance', () => {
		for (const balance of [0, -50]) {
			const res = validateDebtCollectionAmount(100, balance);
			assert.equal(res.ok, false);
			if (!res.ok) {
				assert.equal(res.status, 409);
				assert.equal(res.code, 'NO_PENDING_DEBT');
			}
		}
	});

	it('prevents overpayment by even one cent', () => {
		const res = validateDebtCollectionAmount(4000.01, 4000);
		assert.equal(res.ok, false);
		if (!res.ok) {
			assert.equal(res.status, 409);
			assert.equal(res.code, 'DEBT_OVERPAYMENT');
		}
	});
});

describe('matchesDebtCollectionReplay', () => {
	const existing = {
		type: 'PAYMENT',
		clientId: 'client-1',
		amount: '-4000.00',
		balance: '0.00',
		cashSessionId: 'session-2',
		cashSession: { channel: 'LOCAL', cajaNumber: 1 }
	};
	const target = { clientId: 'client-1', amount: 4000, sessionId: 'session-2', cajaNumber: 1, method: 'CASH' as const };

	it('matches an identical debt collection retry', () => {
		assert.equal(matchesDebtCollectionReplay(existing, target), true);
	});

	it('treats a collection without method as cash and rejects a different method', () => {
		assert.equal(matchesDebtCollectionReplay({ ...existing, paymentMethod: null }, target), true);
		assert.equal(matchesDebtCollectionReplay({ ...existing, paymentMethod: 'QR' }, target), false);
		assert.equal(matchesDebtCollectionReplay({ ...existing, paymentMethod: 'QR' }, { ...target, method: 'QR' }), true);
	});

	it('rejects mismatched amount, client, session, channel, caja or type', () => {
		assert.equal(matchesDebtCollectionReplay(existing, { ...target, amount: 3999.99 }), false);
		assert.equal(matchesDebtCollectionReplay(existing, { ...target, clientId: 'client-2' }), false);
		assert.equal(matchesDebtCollectionReplay(existing, { ...target, sessionId: 'session-3' }), false);
		assert.equal(matchesDebtCollectionReplay(existing, { ...target, cajaNumber: 2 }), false);
		assert.equal(matchesDebtCollectionReplay({ ...existing, type: 'CHARGE' }, target), false);
		assert.equal(
			matchesDebtCollectionReplay({ ...existing, cashSession: { channel: 'DISTRIBUIDORA', cajaNumber: 1 } }, target),
			false
		);
	});
});

describe('computeSessionExpectedCash', () => {
	it('models day 1 mixed cash/account sale and day 2 debt collection without duplicating sales', () => {
		// Day 1: 10000 sale = 6000 cash + 4000 account -> closing expected cash rises by 6000.
		const day1Expected = computeSessionExpectedCash({
			openingCash: 5000,
			totalCash: 6000,
			totalDebtCollected: 0,
			totalWithdrawn: 0
		});
		assert.equal(day1Expected, 11000);

		// Day 2: 0 cash sales + 4000 debt collected -> closing expected cash rises by 4000.
		const day2Expected = computeSessionExpectedCash({
			openingCash: 2000,
			totalCash: 0,
			totalDebtCollected: 4000,
			totalWithdrawn: 0
		});
		assert.equal(day2Expected, 6000);
	});

	it('subtracts active withdrawals and preserves exact cents', () => {
		assert.equal(
			computeSessionExpectedCash({
				openingCash: 0.1,
				totalCash: 0.2,
				totalDebtCollected: 100.05,
				totalWithdrawn: 0.1
			}),
			100.25
		);
	});
});
