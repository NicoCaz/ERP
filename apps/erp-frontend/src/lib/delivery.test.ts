import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isWalkIn, mapsUrl, paymentTotals, vehicleLoad } from './delivery.ts';

const item = (productId: string, name: string, quantity: number) => ({ productId, quantity, product: { name } });
const orders = [
	{ status: 'CONFIRMED', items: [item('q', 'QUILMES 1L', 24), item('f', 'FERNET 750ML', 6)], payments: [{ method: 'CASH', amount: '1000.10' }] },
	{ status: 'CONFIRMED', items: [item('q', 'QUILMES 1L', 12)], payments: [{ method: 'ACCOUNT', amount: '500.00' }] },
	{ status: 'CONFIRMED', items: [item('q', 'QUILMES 1L', 1)], payments: [{ method: 'CASH', amount: '2000.20' }, { method: 'TRANSFER', amount: '300' }] }
];

describe('isWalkIn', () => {
	const client = { cuit: '20123456789', address: 'Street 1', phone: null };
	it('hides the shared client address only for occasional clients', () => {
		assert.equal(isWalkIn({ quoteName: null, client }), false);
		assert.equal(isWalkIn({ quoteName: 'Juan', client }), true);
		assert.equal(isWalkIn({ quoteName: null, client: { ...client, cuit: '00000000000' } }), true);
	});
});

describe('vehicleLoad', () => {
	it('adds the units of each product across the orders, by name', () => {
		assert.deepEqual(vehicleLoad(orders), [
			{ productId: 'f', name: 'FERNET 750ML', quantity: 6 },
			{ productId: 'q', name: 'QUILMES 1L', quantity: 37 }
		]);
	});
	it('is empty without orders', () => assert.deepEqual(vehicleLoad([]), []));
});

describe('paymentTotals', () => {
	it('adds the amounts by payment method, in whole cents', () => {
		assert.deepEqual(paymentTotals(orders), [
			{ method: 'CASH', amount: 3000.3 },
			{ method: 'ACCOUNT', amount: 500 },
			{ method: 'TRANSFER', amount: 300 }
		]);
	});
});

describe('mapsUrl', () => {
	const query = (address: string) => new URL(mapsUrl(address)).searchParams.get('query');
	it('adds the city to a bare street', () => assert.equal(query('Berutti 6306'), 'Berutti 6306, Mar del Plata'));
	it('keeps an address that already names its city', () => {
		assert.equal(query('Calle 21 1450, Miramar'), 'Calle 21 1450, Miramar');
		assert.equal(query('Colón 100 mar del plata'), 'Colón 100 mar del plata');
	});
	it('escapes what the client typed', () => assert.equal(query('San Juan & Luro #2'), 'San Juan & Luro #2, Mar del Plata'));
});
