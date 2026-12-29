// Run with: node --test src/lib/combo-prefill.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_COMBO_ITEMS, MAX_COMBO_QUANTITY, parseComboPrefill } from './combo-prefill.ts';

const products = [{ id: 'fernet' }, { id: 'coca' }];
const parse = (query: string, active = products) => parseComboPrefill(new URLSearchParams(query), active);

describe('parseComboPrefill', () => {
	it('parses products, quantities and the encoded name', () => {
		assert.deepEqual(parse(`combo=fernet:1,coca:2&nombre=${encodeURIComponent('Combo Fernet + Coca & hielo')}`), {
			mode: 'COMBO',
			name: 'Combo Fernet + Coca & hielo',
			items: [
				{ productId: 'fernet', quantity: 1 },
				{ productId: 'coca', quantity: 2 }
			],
			missingCount: 0
		});
	});

	it('returns null without a combo', () => {
		for (const query of ['', 'combo=', 'combo=%20,,', 'nombre=Solo+nombre']) assert.equal(parse(query), null);
	});

	it('drops and counts unknown products', () => {
		const result = parse('combo=fernet:1,ghost:1,ghost:2');
		assert.deepEqual(result?.items, [{ productId: 'fernet', quantity: 1 }]);
		assert.equal(result?.missingCount, 1);
		assert.deepEqual(parse('combo=ghost:1'), { mode: 'COMBO', name: '', items: [], missingCount: 1 });
	});

	it('drops and counts invalid quantities', () => {
		for (const quantity of ['0', '-1', 'NaN', '1.5', '', '1e1', 'Infinity', '1:2', String(MAX_COMBO_QUANTITY + 1)]) {
			const result = parse(`combo=fernet:${quantity},coca:1`);
			assert.deepEqual(result?.items, [{ productId: 'coca', quantity: 1 }], quantity);
			assert.equal(result?.missingCount, 1, quantity);
		}
		assert.equal(parse('combo=fernet')?.missingCount, 1);
	});

	it('merges duplicates and caps the merged quantity', () => {
		assert.deepEqual(parse('combo=fernet:1,coca:1,fernet:2')?.items, [
			{ productId: 'fernet', quantity: 3 },
			{ productId: 'coca', quantity: 1 }
		]);
		assert.equal(parse('combo=fernet:60,fernet:60')?.items[0].quantity, MAX_COMBO_QUANTITY);
	});

	it('caps the number of products and the name length', () => {
		const many = Array.from({ length: MAX_COMBO_ITEMS + 2 }, (_, i) => ({ id: `p${i}` }));
		const result = parse(`combo=${many.map((p) => `${p.id}:1`).join(',')}&nombre=${'x'.repeat(500)}`, many);
		assert.equal(result?.items.length, MAX_COMBO_ITEMS);
		assert.equal(result?.missingCount, 2);
		assert.equal(result?.name.length, 120);
	});
});
