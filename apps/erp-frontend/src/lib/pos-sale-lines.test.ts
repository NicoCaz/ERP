// Run: node --test src/lib/pos-sale-lines.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isVariableSku, posLineError } from './pos-sale-lines.ts';

const P = '11111111-1111-4111-8111-111111111111';

describe('posLineError', () => {
	it('accepts catalog lines, with or without a justified surcharge', () => {
		assert.equal(posLineError({ productId: P, quantity: 2, unitPrice: 1000 }), null);
		assert.equal(posLineError({ productId: P, quantity: 2, unitPrice: 1000, unitSurcharge: 150.5, surchargeReason: 'Frío' }), null);
	});

	it('rejects a surcharge without reason, non-positive, fractional cents or off-catalog', () => {
		assert.match(posLineError({ productId: P, quantity: 1, unitSurcharge: 100 })!, /motivo/);
		assert.match(posLineError({ productId: P, quantity: 1, unitSurcharge: 100, surchargeReason: '  ' })!, /motivo/);
		assert.match(posLineError({ productId: P, quantity: 1, unitSurcharge: 0, surchargeReason: 'x' })!, /mayor a 0/);
		assert.match(posLineError({ productId: P, quantity: 1, unitSurcharge: 1.005, surchargeReason: 'x' })!, /centavos/);
		assert.match(posLineError({ variableSku: 'QUESO-SUELTO', quantity: 1, unitPrice: 500, unitSurcharge: 10, surchargeReason: 'x' })!, /catálogo/);
	});

	it('accepts a portion per line and rejects malformed portions', () => {
		assert.equal(posLineError({ variableSku: 'SALAME-SUELTO', quantity: 1, unitPrice: 2350.4 }), null);
		assert.equal(posLineError({ variableSku: 'ENVASE', quantity: 1, unitPrice: 1000 }), null);
		assert.match(posLineError({ variableSku: 'JAMON-SUELTO', quantity: 1, unitPrice: 100 })!, /inválido/);
		assert.match(posLineError({ variableSku: 'QUESO-SUELTO', productId: P, quantity: 1, unitPrice: 100 })!, /productId/);
		assert.match(posLineError({ variableSku: 'QUESO-SUELTO', quantity: 2, unitPrice: 100 })!, /cantidad 1/);
		assert.match(posLineError({ variableSku: 'QUESO-SUELTO', quantity: 1 })!, /monto/);
		assert.match(posLineError({ variableSku: 'QUESO-SUELTO', quantity: 1, unitPrice: 0 })!, /monto/);
	});

	it('rejects amounts below a cent or above the database limit', () => {
		for (const amount of [0.0000001, 10_000_000_000]) {
			assert.ok(posLineError({ variableSku: 'QUESO-SUELTO', quantity: 1, unitPrice: amount }));
			assert.ok(posLineError({ productId: P, quantity: 1, unitSurcharge: amount, surchargeReason: 'Frío' }));
		}
	});

	it('knows only the two seeded variable SKUs', () => {
		assert.equal(isVariableSku('QUESO-SUELTO'), true);
		assert.equal(isVariableSku('MONTO-AJUSTE'), false);
		assert.equal(isVariableSku(null), false);
	});
});

describe('credit sales and cash-only offers', async () => {
	const { applyOffersToCart } = await import('./pos-offers.ts');
	const cart = [{ product: { id: 'p1' }, quantity: 2, description: 'Coca', unitPrice: 1000 }];
	const offer = { id: 'o', name: '2x1500', type: 'COMBO', discountType: 'FIXED', totalPrice: 1500, items: [{ productId: 'p1', quantity: 2 }] };
	it('drops a cash-only promotion when part of the sale goes to ACCOUNT', () => {
		assert.equal(applyOffersToCart(cart, [offer], ['CASH']).total, 1500);
		assert.equal(applyOffersToCart(cart, [offer], ['CASH', 'ACCOUNT']).total, 2000);
	});
});
