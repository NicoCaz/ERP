import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isSamePurchase, purchaseAlert, spreadTotal, toUnits } from './purchase.ts';

describe('toUnits', () => {
	it('turns packs into units and the pack price into a unit cost', () => {
		assert.deepEqual(toUnits({ quantity: 10, pack: 6, price: 9831.6 }), { units: 60, unitCost: 1638.6 });
		assert.deepEqual(toUnits({ quantity: '3', pack: '24', price: '40000' }), { units: 72, unitCost: 1666.67 });
	});

	it('an empty pack means single units', () => {
		assert.deepEqual(toUnits({ quantity: 5, pack: '', price: 100 }), { units: 5, unitCost: 100 });
	});

	it('is null until quantity, pack and price are usable', () => {
		const ok = { quantity: 1, pack: 1, price: 1 };
		for (const bad of [{ quantity: '' }, { quantity: 0 }, { quantity: 1.5 }, { quantity: -2 }, { pack: 0 }, { pack: 2.5 }, { price: '' }, { price: -1 }, { price: 'x' }])
			assert.equal(toUnits({ ...ok, ...bad }), null, JSON.stringify(bad));
	});
});

describe('purchaseAlert', () => {
	it('flags a cost at or above a sale price, as when the pack price is typed as the unit price', () => {
		assert.deepEqual(purchaseAlert(19004.4, null, [3500, 3200]), { kind: 'loss', salePrice: 3200 });
		assert.deepEqual(purchaseAlert(100, 100, [100]), { kind: 'loss', salePrice: 100 });
	});

	it('says how much the cost rose since the last purchase', () => {
		assert.deepEqual(purchaseAlert(112, 100, [200]), { kind: 'up', percent: 12 });
		assert.equal(purchaseAlert(100.5, 100, [200]), null);
	});

	it('flags a cost far below the last one, or below the sale price when there is no last one', () => {
		assert.deepEqual(purchaseAlert(60, 100, [200]), { kind: 'low' });
		assert.deepEqual(purchaseAlert(50, null, [200]), { kind: 'low' });
		assert.equal(purchaseAlert(75, 100, [200]), null);
		assert.equal(purchaseAlert(120, null, [200]), null);
	});

	it('stays quiet without a cost or without prices', () => {
		assert.equal(purchaseAlert(0, 100, [200]), null);
		assert.equal(purchaseAlert(100, null, []), null);
		assert.equal(purchaseAlert(100, null, [0]), null);
	});
});

describe('spreadTotal', () => {
	it('scales every price so the rows add up to the invoice total (VAT, taxes)', () => {
		const rows = [{ quantity: 2, pack: 6, price: 1000 }, { quantity: 1, pack: 1, price: 500 }];
		assert.deepEqual(spreadTotal(rows, 3025).map((r) => r.price), [1210, 605]);
	});

	it('leaves rows alone when they add up to nothing', () => {
		const rows = [{ quantity: '', pack: 1, price: '' }];
		assert.deepEqual(spreadTotal(rows, 100), rows);
	});
});

describe('isSamePurchase', () => {
	const a = [{ productId: 'coca', quantity: 90 }, { productId: 'sprite', quantity: 120 }];
	it('ignores order and split rows, not quantities or products', () => {
		assert.equal(isSamePurchase(a, [a[1], a[0]]), true);
		assert.equal(isSamePurchase(a, [{ productId: 'coca', quantity: 40 }, { productId: 'coca', quantity: 50 }, a[1]]), true);
		assert.equal(isSamePurchase(a, [{ productId: 'coca', quantity: 91 }, a[1]]), false);
		assert.equal(isSamePurchase(a, [a[0]]), false);
	});
});
