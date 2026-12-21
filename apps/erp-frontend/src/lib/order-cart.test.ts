// Run with (Node >= 22.6): node src/lib/order-cart.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { priceOrderCart } from './order-cart.ts';

const brahma = { productId: 'brahma-1l', name: 'BRAHMA 1 LITRO', unitPrice: 3316 };
const twoCrates = {
	id: 'o1',
	name: '2 cajones Brahma',
	type: 'QTY_BREAK',
	discountType: 'FIXED',
	totalPrice: 75960, // 3165 c/u
	items: [{ productId: 'brahma-1l', quantity: 24 }]
};

describe('priceOrderCart', () => {
	it('submits lines in the order they were loaded, offers included', () => {
		const pepsi = { productId: 'pepsi', name: 'PEPSI 1.5L', unitPrice: 2778.9, quantity: 6 };
		const r = priceOrderCart([{ ...brahma, quantity: 24 }, pepsi], [twoCrates], 'CASH');
		assert.deepEqual(r.lines.map((l) => l.productId), ['brahma-1l', 'pepsi']);
	});

	it('applies a quantity offer once the threshold is reached', () => {
		const r = priceOrderCart([{ ...brahma, quantity: 24 }], [twoCrates], 'CASH');
		assert.deepEqual(r.lines, [{ productId: 'brahma-1l', quantity: 24, unitPrice: 3165 }]);
		assert.deepEqual(r.byProduct.get('brahma-1l'), { subtotal: 75960, offers: ['2 cajones Brahma'] });
		assert.equal(r.total, 75960);
	});

	it('keeps the wholesale list price below the threshold', () => {
		const r = priceOrderCart([{ ...brahma, quantity: 12 }], [twoCrates], 'CASH');
		assert.deepEqual(r.lines, [{ productId: 'brahma-1l', quantity: 12, unitPrice: 3316 }]);
		assert.deepEqual(r.byProduct.get('brahma-1l')?.offers, []);
	});

	it('follows the offer payment-method rule (cash only by default)', () => {
		const r = priceOrderCart([{ ...brahma, quantity: 24 }], [twoCrates], 'ACCOUNT');
		assert.equal(r.total, 24 * 3316);
	});

	it('applies the delivery surcharge on top of the offer price', () => {
		const r = priceOrderCart([{ ...brahma, quantity: 24 }], [twoCrates], 'CASH', (p) => Math.round(p * 105) / 100);
		assert.equal(r.lines[0].unitPrice, 3323.25);
	});

	it('skips offers for an item marked noPromo and keeps its typed price', () => {
		const r = priceOrderCart([{ ...brahma, unitPrice: 3299.9, quantity: 24, noPromo: true }], [twoCrates], 'CASH');
		assert.deepEqual(r.lines, [{ productId: 'brahma-1l', quantity: 24, unitPrice: 3299.9 }]);
		assert.deepEqual(r.byProduct.get('brahma-1l'), { subtotal: 79197.6, offers: [] });
		assert.deepEqual(r.applied, []);
	});
});
