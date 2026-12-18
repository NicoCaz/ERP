// Run: node --test src/lib/checkout-guards.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasExactCents, isUuid, itemsFingerprint, requestKeyFor, toCents } from './checkout-guards.ts';

describe('isUuid', () => {
	it('accepts a canonical uuid', () => {
		assert.equal(isUuid('3f2b8c1e-9a4d-4c7e-8b1a-0d2e3f4a5b6c'), true);
	});

	it('rejects 36 dashes and other 36-char strings', () => {
		assert.equal(isUuid('-'.repeat(36)), false);
		assert.equal(isUuid('3f2b8c1e9a4d-4c7e-8b1a-0d2e3f4a5b6c-'), false);
		assert.equal(isUuid('zzzzzzzz-9a4d-4c7e-8b1a-0d2e3f4a5b6c'), false);
	});
});

describe('hasExactCents / toCents', () => {
	it('accepts whole cents and rejects fractions of a cent', () => {
		assert.equal(hasExactCents(10.05), true);
		assert.equal(hasExactCents(0.1 + 0.2), true);
		assert.equal(hasExactCents(1.005), false);
		assert.equal(hasExactCents(Number.NaN), false);
		assert.equal(hasExactCents(Infinity), false);
	});

	it('converts to integer cents', () => {
		assert.equal(toCents(0.1 + 0.2), 30);
		assert.equal(toCents(1234.56), 123456);
	});
});

describe('itemsFingerprint', () => {
	it('ignores order and sums duplicated products', () => {
		assert.equal(
			itemsFingerprint([{ productId: 'b', quantity: 1 }, { productId: 'a', quantity: 2 }, { productId: 'b', quantity: 3 }]),
			itemsFingerprint([{ productId: 'a', quantity: 2 }, { productId: 'b', quantity: 4 }]),
		);
	});

	it('changes when a quantity changes', () => {
		assert.notEqual(itemsFingerprint([{ productId: 'a', quantity: 1 }]), itemsFingerprint([{ productId: 'a', quantity: 2 }]));
	});
});

describe('requestKeyFor', () => {
	let n = 0;
	const newId = () => `id-${++n}`;

	it('keeps the id when retrying the exact same payload', () => {
		const first = requestKeyFor(null, { items: [1], total: 10 }, newId);
		assert.equal(requestKeyFor(first, { items: [1], total: 10 }, newId).id, first.id);
	});

	it('issues a new id when the payload changes', () => {
		const first = requestKeyFor(null, { items: [1], total: 10 }, newId);
		assert.notEqual(requestKeyFor(first, { items: [1, 2], total: 20 }, newId).id, first.id);
	});
});
