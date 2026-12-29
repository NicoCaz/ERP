import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { estimateCost } from './estimated-cost.ts';
import { summarizeCajas } from './day-report.js';

const wholesale = (price: string) => ({ price, priceTier: { name: 'Mayorista', isDefault: false } });
const retail = (price: string) => ({ price, priceTier: { name: 'Local', isDefault: true } });

describe('estimateCost', () => {
	it('takes 11% off the wholesale price, even when there is a retail price', () => {
		assert.equal(estimateCost([wholesale('1110.00')]), 1000);
		assert.equal(estimateCost([retail('1600.00'), wholesale('1110.00')]), 1000);
	});

	it('takes 60% off the retail price only when there is no wholesale price', () => {
		assert.equal(estimateCost([retail('1600.00')]), 1000);
		assert.equal(estimateCost([wholesale('0'), retail('1600.00')]), 1000);
	});

	it('returns null without a usable price', () => {
		assert.equal(estimateCost([]), null);
		assert.equal(estimateCost([wholesale('0'), retail('0')]), null);
	});
});

describe('summarizeCajas cost quality', () => {
	const sale = (items: object[]) => ({
		id: 's', createdAt: new Date(), channel: 'LOCAL', total: 3000, payments: [],
		cashSession: { cajaNumber: 1, channel: 'LOCAL' }, items
	});
	const item = (productId: string, unitCost: number, costEstimated: boolean) => ({
		productId, quantity: 1, unitPrice: 1000, subtotal: 1000, unitCost, costEstimated,
		product: { id: productId, name: productId, sku: null }
	});

	it('adds up estimated cost and revenue without any cost, and flags the product', () => {
		const day = summarizeCajas([sale([item('real', 700, false), item('est', 625, true), item('none', 0, false)])] as never);
		assert.equal(day.estimatedCost, 625);
		assert.equal(day.uncostedRevenue, 1000);
		const products = day.cajas.flatMap((c) => c.products);
		assert.deepEqual(
			Object.fromEntries(products.map((p) => [p.productId, p.costEstimated])),
			{ real: false, est: true, none: false }
		);
	});
});
