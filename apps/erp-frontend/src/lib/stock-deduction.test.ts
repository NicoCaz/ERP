// Run: node --test src/lib/stock-deduction.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateStockItems, computeAvailableDeduction } from './stock-deduction.ts';

describe('computeAvailableDeduction', () => {
	it('skips products without an inventory row', () => {
		assert.equal(computeAvailableDeduction(undefined, 3), 0);
	});

	it('skips products with zero or negative stock', () => {
		assert.equal(computeAvailableDeduction(0, 3), 0);
		assert.equal(computeAvailableDeduction(-5, 3), 0);
	});

	it('never deducts more than the known stock', () => {
		assert.equal(computeAvailableDeduction(2, 5), 2);
	});

	it('deducts the requested quantity when stock covers it', () => {
		assert.equal(computeAvailableDeduction(10, 4), 4);
	});

	it('ignores non-positive requests', () => {
		assert.equal(computeAvailableDeduction(10, 0), 0);
	});
});

describe('aggregateStockItems', () => {
	it('sums duplicated products and sorts by productId', () => {
		assert.deepEqual(
			aggregateStockItems([
				{ productId: 'b', quantity: 1 },
				{ productId: 'a', quantity: 2 },
				{ productId: 'b', quantity: 3 },
			]),
			[
				{ productId: 'a', quantity: 2 },
				{ productId: 'b', quantity: 4 },
			],
		);
	});
});
