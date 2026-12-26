import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkoutPayments, priceCart, saleItem, setLinePrice, splitRemainder, unitIncrease, type CartItem } from './caja-checkout.ts';
import { requestKeyFor } from './checkout-guards.ts';
import type { PosProduct } from './services/pos.service';

test('catalog price survives a cash offer, a per-unit increase, a payment change and reset', () => {
	const item: CartItem = {
		product: { id: 'p' } as PosProduct, description: 'Pan', quantity: 3, unitPrice: 100,
		unitSurcharge: unitIncrease(80, 90.25), surchargeReason: 'Entrega'
	};
	const offers = [{ id: 'promo', name: 'Par', discountType: 'FIXED', totalPrice: 140, items: [{ productId: 'p', quantity: 2 }] }];
	const cash = priceCart([item], offers, 'CASH');
	assert.deepEqual(cash.rows, [{ base: 240, unit: 80, total: 270.75 }]);
	assert.equal(cash.total, 270.75);
	assert.equal(priceCart([item], offers, ['CASH', 'ACCOUNT']).total, 330.75);
	assert.equal(splitRemainder([item], offers, 200, 'CASH', 'ACCOUNT'), 130.75);
	assert.equal(splitRemainder([item], offers, 0, 'ACCOUNT', 'CASH'), 270.75);
	assert.deepEqual(saleItem(item), { productId: 'p', description: 'Pan', quantity: 3, unitPrice: 100, unitSurcharge: 10.25, surchargeReason: 'Entrega' });
	assert.equal(unitIncrease(80, 79), 0);
	assert.equal(unitIncrease(80, 80.005), 0);
	assert.equal(priceCart([{ ...item, unitSurcharge: undefined }], offers, 'CASH').total, 240);
});

test('+10% raises only its own line, follows its price and toggles off', () => {
	const line = (id: string, unitPrice: number): CartItem => ({ product: { id } as PosProduct, description: id, quantity: 2, unitPrice });
	const cashOnly = line('a', 4990);
	const normal = line('b', 1000);
	setLinePrice(cashOnly, 4990, true);
	assert.deepEqual(priceCart([cashOnly, normal], [], 'QR').rows.map((r) => r.total), [10978, 2000]);
	setLinePrice(cashOnly, 4988.05);
	assert.equal(cashOnly.unitSurcharge, 498.81);
	assert.ok(saleItem(cashOnly).surchargeReason);
	assert.ok(!('tenPercent' in saleItem(cashOnly)));
	setLinePrice(cashOnly, 4990, false);
	assert.equal(priceCart([cashOnly, normal], [], 'QR').total, 11980);
	const manual: CartItem = { ...line('c', 100), unitSurcharge: 5, surchargeReason: 'Aumento 10%' };
	setLinePrice(manual, 200);
	assert.equal(manual.unitSurcharge, 5);
});

test('each portion sends only its SKU, single quantity and entered price', () => {
	const cheese: CartItem = { product: null, description: 'Queso', quantity: 1, unitPrice: 250, variableSku: 'QUESO-SUELTO' };
	const items: CartItem[] = [cheese, { ...cheese, unitPrice: 300 }, { ...cheese, variableSku: 'SALAME-SUELTO', unitPrice: 750 }];
	assert.equal(priceCart(items, [], 'CASH').total, 1300);
	assert.deepEqual(items.map(saleItem), [
		{ variableSku: 'QUESO-SUELTO', quantity: 1, unitPrice: 250 },
		{ variableSku: 'QUESO-SUELTO', quantity: 1, unitPrice: 300 },
		{ variableSku: 'SALAME-SUELTO', quantity: 1, unitPrice: 750 }
	]);
});

test('only positive credit requires and sends a customer, including partial sales', () => {
	const cash = { method: 'CASH' as const, amount: 6000 };
	const account = { method: 'ACCOUNT' as const, amount: 4000 };
	assert.equal(checkoutPayments(10000, [cash, account]), null);
	assert.equal(checkoutPayments(4000, [account]), null);
	assert.equal(checkoutPayments(4000, [account], 'a')?.clientId, 'a');
	assert.deepEqual(checkoutPayments(10000, [cash, account], 'a'), { payments: [cash, account], clientId: 'a' });
	assert.equal(checkoutPayments(6000, [cash, { ...account, amount: 0 }], 'a')?.clientId, undefined);
	assert.equal(checkoutPayments(10000.01, [cash, account], 'a'), null);
	assert.equal(checkoutPayments(10000, [cash, { ...account, amount: 4000.001 }], 'a'), null);
});

test('retrying a collection reuses its key only in the same session for the same payment', () => {
	const payload = { clientId: 'a', amount: 4000, cajaNumber: 1, sessionId: 's' };
	const key = requestKeyFor(null, payload);
	assert.equal(requestKeyFor(key, { ...payload }).id, key.id);
	for (const change of [{ amount: 2000 }, { clientId: 'b' }, { sessionId: 's2' }, { cajaNumber: 2 }]) {
		assert.notEqual(requestKeyFor(key, { ...payload, ...change }).id, key.id);
	}
});
