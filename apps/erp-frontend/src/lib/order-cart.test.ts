// Run with (Node >= 22.6): node src/lib/order-cart.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { agreedPrice, priceOrderCart, surcharge } from './order-cart.ts';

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

	// A confirmed quote charges what the client was told, not today's list or offers.
	const agreed = [{ quantity: 24, unitPrice: 3100 }, { quantity: 6, unitPrice: 3300.55 }];

	it('keeps the lines of a quote exactly, ignoring offers', () => {
		const r = priceOrderCart([{ ...brahma, quantity: 30, agreed }], [twoCrates], 'CASH');
		assert.deepEqual(r.lines, agreed.map((l) => ({ productId: 'brahma-1l', ...l })));
		assert.equal(r.total, 94203.3);
		assert.deepEqual(r.applied, []);
	});

	it('keeps the agreed price when the quantity of a quote changes', () => {
		const one = priceOrderCart([{ ...brahma, quantity: 10, agreed: [{ quantity: 24, unitPrice: 3100 }] }], [], 'CASH');
		assert.deepEqual(one.lines, [{ productId: 'brahma-1l', quantity: 10, unitPrice: 3100 }]);
		// Two prices for the same product: the average that was agreed.
		assert.equal(agreedPrice(agreed), 3140.11);
		const mixed = priceOrderCart([{ ...brahma, quantity: 10, agreed }], [], 'CASH');
		assert.deepEqual(mixed.lines, [{ productId: 'brahma-1l', quantity: 10, unitPrice: 3140.11 }]);
	});

	it('does not add the delivery surcharge twice: agreed prices already include the one of the quote', () => {
		const pepsi = { productId: 'pepsi', name: 'PEPSI', unitPrice: 100, quantity: 1 };
		const quoted = { ...brahma, quantity: 1, agreed: [{ quantity: 1, unitPrice: 105 }] };
		const at = (pct: number, quoted_: number) =>
			priceOrderCart([quoted, pepsi], [], 'CASH', surcharge(pct), surcharge(pct, quoted_)).lines.map((l) => l.unitPrice);
		assert.deepEqual(at(5, 5), [105, 105]);
		assert.deepEqual(at(0, 5), [100, 100]);
		assert.deepEqual(at(10, 0), [115.5, 110]);
	});
});
