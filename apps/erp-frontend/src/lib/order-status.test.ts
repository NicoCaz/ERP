// Run: node --test-reporter=tap src/lib/order-status.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canCancel, canTransition, nextStatuses } from './order-status.ts';

describe('canTransition', () => {
	it('rejects every move out of CANCELLED', () => {
		for (const to of ['PENDING', 'CONFIRMED', 'DELIVERED'] as const) {
			assert.equal(canTransition('CANCELLED', to), false, to);
		}
		assert.deepEqual(nextStatuses('CANCELLED'), []);
	});

	it('rejects DELIVERED -> PENDING', () => assert.equal(canTransition('DELIVERED', 'PENDING'), false));
	it('rejects DELIVERED -> CONFIRMED', () => assert.equal(canTransition('DELIVERED', 'CONFIRMED'), false));
	it('rejects CONFIRMED -> PENDING', () => assert.equal(canTransition('CONFIRMED', 'PENDING'), false));

	it('rejects CANCELLED as a plain status change (must go through cancelOrder)', () => {
		for (const from of ['PENDING', 'CONFIRMED', 'DELIVERED'] as const) {
			assert.equal(canTransition(from, 'CANCELLED'), false, from);
		}
	});

	it('allows PENDING -> CONFIRMED', () => assert.equal(canTransition('PENDING', 'CONFIRMED'), true));
	it('allows PENDING -> DELIVERED', () => assert.equal(canTransition('PENDING', 'DELIVERED'), true));
	it('allows CONFIRMED -> DELIVERED', () => assert.equal(canTransition('CONFIRMED', 'DELIVERED'), true));

	it('lists next statuses in forward order', () => {
		assert.deepEqual(nextStatuses('PENDING'), ['CONFIRMED', 'DELIVERED']);
		assert.deepEqual(nextStatuses('CONFIRMED'), ['DELIVERED']);
		assert.deepEqual(nextStatuses('DELIVERED'), []);
	});
});

describe('canCancel', () => {
	it('allows PENDING and CONFIRMED only (previous cancelOrder rule)', () => {
		assert.equal(canCancel('PENDING'), true);
		assert.equal(canCancel('CONFIRMED'), true);
		assert.equal(canCancel('DELIVERED'), false);
		assert.equal(canCancel('CANCELLED'), false);
	});
});
