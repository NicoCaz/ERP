// Run: node --test-reporter=tap src/lib/order-status.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { canCancel, canTransition, cancelBlockReason, nextStatuses } from './order-status.ts';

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

describe('cancelBlockReason', () => {
	it('blocks an order with an ISSUED invoice', () => {
		assert.match(cancelBlockReason('CONFIRMED', { hasIssuedInvoice: true }) ?? '', /factura emitida/);
		assert.equal(canCancel('PENDING', { hasIssuedInvoice: true }), false);
	});

	it('blocks an order whose cash session is CLOSED', () => {
		assert.match(cancelBlockReason('PENDING', { sessionClosed: true }) ?? '', /caja.*cerrada/);
		assert.equal(canCancel('CONFIRMED', { sessionClosed: true }), false);
	});

	it('allows PENDING/CONFIRMED without invoice and with open or no session', () => {
		for (const from of ['PENDING', 'CONFIRMED'] as const) {
			assert.equal(cancelBlockReason(from, { hasIssuedInvoice: false, sessionClosed: false }), null, from);
			assert.equal(canCancel(from, { hasIssuedInvoice: false, sessionClosed: false }), true, from);
		}
	});
});
