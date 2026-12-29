import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { matchPurchases, offerText, orderView, splitPayments } from './assistant-view.ts';

describe('splitPayments', () => {
	it('never counts credit sales as money collected', () => {
		assert.deepEqual(
			splitPayments([
				{ method: 'CASH', total: '1000.10' },
				{ method: 'ACCOUNT', total: '500' },
				{ method: 'TRANSFER', total: 200 },
				{ method: 'QR', total: '0.00' }
			]),
			{
				collected: 1200.1,
				soldOnCredit: 500,
				byPaymentMethod: [
					{ method: 'Efectivo', total: 1000.1 },
					{ method: 'Transferencia', total: 200 }
				]
			}
		);
	});
});

describe('orderView', () => {
	const order = {
		orderNumber: 2126,
		status: 'CONFIRMED',
		channel: 'DISTRIBUIDORA',
		cashSessionId: null,
		deliveryRouteId: null,
		total: '15000.50',
		createdAt: new Date('2026-12-22T01:30:00Z'),
		client: { name: 'Juan Pérez', businessName: 'Kiosco Juan' }
	};

	it('shows the order number, the client as on screen and the Argentine time', () => {
		assert.deepEqual(orderView(order), {
			number: '#2126',
			client: 'Kiosco Juan',
			status: 'Falta entregar',
			soldAt: 'Oficina',
			total: 15000.5,
			createdAt: '2026-12-21 22:30'
		});
	});

	it('tells apart a till sale, an order on a route and a quote', () => {
		assert.equal(orderView({ ...order, cashSessionId: 's' }).status, 'Vendido');
		assert.equal(orderView({ ...order, cashSessionId: 's', channel: 'LOCAL' }).soldAt, 'Caja del local');
		assert.equal(orderView({ ...order, cashSessionId: 's' }).soldAt, 'Caja distribuidora');
		assert.equal(orderView({ ...order, deliveryRouteId: 'r' }).status, 'En reparto');
		assert.equal(orderView({ ...order, status: 'QUOTE' }).status, 'Presupuesto');
		assert.equal(orderView({ ...order, status: 'PENDING' }).status, 'Falta confirmar');
		assert.equal(orderView({ ...order, status: 'DELIVERED' }).status, 'Entregado');
		assert.equal(orderView({ ...order, status: 'CANCELLED' }).status, 'Cancelado');
		assert.equal(orderView({ ...order, client: null }).client, 'Consumidor Final');
	});
});

describe('offerText', () => {
	const items = [{ quantity: 3, product: { name: 'Coca 2.25L' } }];
	const base = { name: 'Promo', discountType: 'FIXED', totalPrice: '9000.00', payQuantity: null, discountPercent: null, items };
	it('explains each kind of offer', () => {
		assert.equal(offerText(base), 'Promo: 3 x Coca 2.25L por $9.000,00');
		assert.equal(offerText({ ...base, discountType: 'PAY_X_GET_Y', payQuantity: 2 }), 'Promo: llevando 3 x Coca 2.25L se pagan 2');
		assert.equal(offerText({ ...base, discountType: 'PERCENTAGE', discountPercent: '15.00' }), 'Promo: 3 x Coca 2.25L con 15% de descuento');
	});
});

describe('matchPurchases', () => {
	const branca = { name: 'BRANCA 750ML', quantity: 10, unitCost: 900 };
	const quilmes = { name: 'QUILMES 1L', quantity: 5, unitCost: 1000.1 };
	const lata = { name: 'HEINEKEN 473ML', quantity: 1, unitCost: 800 };
	const purchases = [
		{ id: 'a', reference: 'Hergo A 0001', items: [branca, quilmes, lata] },
		{ id: 'b', reference: null, items: [{ ...lata }] }
	];
	const ids = (search: string) => matchPurchases(purchases, search).purchases.map((p) => p.id);

	it('finds a product the way people call it and adds up only that product', () => {
		const { purchases: found, spent } = matchPurchases(purchases, 'fernet');
		assert.deepEqual(found, [{ ...purchases[0], items: [branca] }]);
		assert.equal(spent, 9000);
	});

	it('finds everything bought from a supplier', () => {
		assert.deepEqual(matchPurchases(purchases, 'hergo').purchases, [purchases[0]]);
		assert.equal(matchPurchases(purchases, 'hergo').spent, 14800.5);
	});

	it('keeps the order, tolerates misheard brands and reports unknown words', () => {
		assert.deepEqual(ids('heinequen'), ['a', 'b']);
		assert.deepEqual(matchPurchases(purchases, 'manaos'), { purchases: [], spent: 0, unknown: ['manaos'] });
	});
});
