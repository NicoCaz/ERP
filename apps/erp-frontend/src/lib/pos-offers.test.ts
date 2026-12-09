// Sin framework: el repo no tiene runner. Correr con (Node >= 22.6):
//   node src/lib/pos-offers.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { applyOffersToCart, listPrice, effectiveOfferPrice, offerAvailableStock } from './pos-offers.ts';

const p = (id: string) => ({ id });
const line = (id: string, quantity: number, unitPrice: number) => ({
	product: p(id), quantity, description: id, unitPrice
});

const gambelX2 = {
	id: 'o1', name: 'GAMBEL x2', discountType: 'FIXED', totalPrice: '10000.00',
	items: [{ productId: 'gambel', quantity: 2 }]
};

describe('applyOffersToCart', () => {
	it('aplica la oferta con cantidad exacta', () => {
		const r = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2]);
		assert.equal(r.total, 10000);
		assert.deepEqual(r.applied, [{ offerId: 'o1', name: 'GAMBEL x2', times: 1, discount: 2000 }]);
	});

	it('el sobrante queda a precio de lista', () => {
		const r = applyOffersToCart([line('gambel', 3, 6000)], [gambelX2]);
		assert.equal(r.total, 16000); // 10000 + 6000
		assert.equal(r.lines.find((l) => !l.offerName)?.quantity, 1);
	});

	it('aplica la oferta varias veces', () => {
		const r = applyOffersToCart([line('gambel', 5, 6000)], [gambelX2]);
		assert.equal(r.total, 26000); // 2x10000 + 6000
		assert.equal(r.applied[0].times, 2);
	});

	it('no aplica si falta cantidad', () => {
		const r = applyOffersToCart([line('gambel', 1, 6000)], [gambelX2]);
		assert.equal(r.applied.length, 0);
		assert.equal(r.total, 6000);
	});

	it('combo de dos productos distintos reparte proporcional y cierra el total', () => {
		const combo = {
			id: 'o2', name: 'Combo', discountType: 'FIXED', totalPrice: '1000',
			items: [{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 1 }]
		};
		const r = applyOffersToCart([line('a', 1, 900), line('b', 1, 300)], [combo]);
		assert.equal(r.total, 1000);
	});

	// unitPrice va a Decimal(12,2): 1000/3 no es exacto, el ticket cobra 999.99.
	// Pantalla, ticket y venta usan el mismo número, así que no hay descuadre de caja.
	it('PAY_X_GET_Y: 3x2 (con el centavo de redondeo)', () => {
		const promo = {
			id: 'o3', name: '3x2', discountType: 'PAY_X_GET_Y', totalPrice: '0', payQuantity: 2,
			items: [{ productId: 'a', quantity: 3 }]
		};
		assert.equal(applyOffersToCart([line('a', 3, 500)], [promo]).total, 999.99);
	});

	it('PERCENTAGE sobre el precio del carrito', () => {
		const promo = {
			id: 'o4', name: '10% off', discountType: 'PERCENTAGE', totalPrice: '0', discountPercent: '10',
			items: [{ productId: 'a', quantity: 2 }]
		};
		assert.equal(applyOffersToCart([line('a', 2, 1000)], [promo]).total, 1800);
	});

	it('ignora ofertas sin ahorro y deja el monto suelto intacto', () => {
		const sinAhorro = { ...gambelX2, id: 'o5', totalPrice: '12000' };
		const suelto = { product: null, quantity: 1, description: 'Ajuste', unitPrice: 500 };
		const r = applyOffersToCart([line('gambel', 2, 6000), suelto], [sinAhorro]);
		assert.equal(r.applied.length, 0);
		assert.equal(r.total, 12500);
	});

	it('por defecto las ofertas solo aplican en CASH (efectivo)', () => {
		const rCash = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'CASH');
		assert.equal(rCash.total, 10000);
		assert.equal(rCash.applied.length, 1);

		// Con tarjeta o QR no aplican ofertas solo efectivo
		const rCard = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'CARD');
		assert.equal(rCard.total, 12000);
		assert.equal(rCard.applied.length, 0);

		const rQr = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'QR');
		assert.equal(rQr.total, 12000);
		assert.equal(rQr.applied.length, 0);
	});

	it('oferta configurada con tarjeta o qr aplica si coincide el medio', () => {
		const promoTarjeta = {
			...gambelX2,
			id: 'o-card',
			name: 'GAMBEL x2 Tarjeta',
			paymentMethods: ['CASH', 'CARD']
		};

		const rCard = applyOffersToCart([line('gambel', 2, 6000)], [promoTarjeta], 'CARD');
		assert.equal(rCard.total, 10000);
		assert.equal(rCard.applied.length, 1);

		// Pero sigue sin aplicar en QR si no está en paymentMethods
		const rQr = applyOffersToCart([line('gambel', 2, 6000)], [promoTarjeta], 'QR');
		assert.equal(rQr.total, 12000);
		assert.equal(rQr.applied.length, 0);
	});

	it('en cobro SPLIT (mixto) solo aplican ofertas que admitan ambos medios', () => {
		// Solo efectivo -> en SPLIT no aplica
		const rSplitSoloCash = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'SPLIT');
		assert.equal(rSplitSoloCash.total, 12000);
		assert.equal(rSplitSoloCash.applied.length, 0);

		// Efectivo + Tarjeta -> en SPLIT sí aplica
		const promoAmbas = { ...gambelX2, id: 'o-both', paymentMethods: ['CASH', 'CARD'] };
		const rSplitAmbas = applyOffersToCart([line('gambel', 2, 6000)], [promoAmbas], 'SPLIT');
		assert.equal(rSplitAmbas.total, 10000);
		assert.equal(rSplitAmbas.applied.length, 1);

		// Efectivo + QR -> aplica si la oferta admite CASH y QR, pero NO si solo admite CASH+CARD
		const promoCashQr = { ...gambelX2, id: 'o-cash-qr', paymentMethods: ['CASH', 'QR'] };
		assert.equal(
			applyOffersToCart([line('gambel', 2, 6000)], [promoCashQr], ['CASH', 'QR']).total,
			10000
		);
		assert.equal(
			applyOffersToCart([line('gambel', 2, 6000)], [promoAmbas], ['CASH', 'QR']).total,
			12000
		);
	});
	it('QTY_BREAK: a partir de cierta cantidad aplica el precio unitario a todas las unidades (ej. 15 x promo 10)', () => {
		const escala10 = {
			id: 'o-scale-10',
			name: 'Promo 10x',
			type: 'QTY_BREAK',
			discountType: 'FIXED',
			totalPrice: '10000.00', // $1.000 c/u
			items: [{ productId: 'cerveza', quantity: 10 }]
		};

		// Llevando 15 unidades a precio base $1.200 c/u -> todas a $1.000 c/u = $15.000 (ahorro $3.000)
		const r = applyOffersToCart([line('cerveza', 15, 1200)], [escala10]);
		assert.equal(r.total, 15000);
		assert.equal(r.lines.length, 1);
		assert.equal(r.lines[0].unitPrice, 1000);
		assert.equal(r.lines[0].quantity, 15);
		assert.equal(r.applied[0].discount, 3000);
	});

	it('QTY_BREAK con múltiples escalas: elige la mejor escala alcanzada para todas las unidades', () => {
		const escala6 = {
			id: 'o-scale-6',
			name: 'Promo 6x',
			type: 'QTY_BREAK',
			discountType: 'FIXED',
			totalPrice: '6600.00', // $1.100 c/u
			items: [{ productId: 'cerveza', quantity: 6 }]
		};
		const escala12 = {
			id: 'o-scale-12',
			name: 'Promo 12x',
			type: 'QTY_BREAK',
			discountType: 'FIXED',
			totalPrice: '12000.00', // $1.000 c/u
			items: [{ productId: 'cerveza', quantity: 12 }]
		};

		// Llevando 15 (supera 12): todas van a $1.000 c/u = $15.000
		const r15 = applyOffersToCart([line('cerveza', 15, 1200)], [escala6, escala12]);
		assert.equal(r15.total, 15000);
		assert.equal(r15.lines[0].unitPrice, 1000);

		// Llevando 8 (supera 6 pero no 12): todas van a $1.100 c/u = $8.800
		const r8 = applyOffersToCart([line('cerveza', 8, 1200)], [escala6, escala12]);
		assert.equal(r8.total, 8800);
		assert.equal(r8.lines[0].unitPrice, 1100);

		// Llevando 5 (no alcanza 6): todas a precio de lista $1.200 c/u = $6.000
		const r5 = applyOffersToCart([line('cerveza', 5, 1200)], [escala6, escala12]);
		assert.equal(r5.total, 6000);
		assert.equal(r5.applied.length, 0);
	});
});

describe('pos-offers helpers', () => {
	it('listPrice obtiene el precio default o el primero', () => {
		const prodDefault = { prices: [{ price: '1500', priceTier: { isDefault: false } }, { price: '1200', priceTier: { isDefault: true } }] };
		assert.equal(listPrice(prodDefault), 1200);

		const prodFirst = { prices: [{ price: '900', priceTier: { isDefault: false } }] };
		assert.equal(listPrice(prodFirst), 900);

		assert.equal(listPrice(null), 0);
	});

	it('effectiveOfferPrice calcula el precio unitario de la oferta para combos y 3x2', () => {
		const combo = {
			id: 'c1',
			name: 'Combo Fernet',
			discountType: 'FIXED',
			totalPrice: '14500',
			items: [
				{ productId: 'f1', quantity: 1, product: { prices: [{ price: '12000', priceTier: { isDefault: true } }] } },
				{ productId: 'c1', quantity: 2, product: { prices: [{ price: '2500', priceTier: { isDefault: true } }] } }
			]
		};
		assert.equal(effectiveOfferPrice(combo), 14500);

		const promo3x2 = {
			id: 'p3x2',
			name: '3x2 Cerveza',
			discountType: 'PAY_X_GET_Y',
			totalPrice: '0',
			payQuantity: 2,
			items: [
				{ productId: 'b1', quantity: 3, product: { prices: [{ price: '3000', priceTier: { isDefault: true } }] } }
			]
		};
		assert.equal(effectiveOfferPrice(promo3x2), 6000);
	});

	it('offerAvailableStock determina cuantos combos se pueden armar segun el inventario', () => {
		const combo = {
			items: [
				{ quantity: 1, product: { inventory: { quantity: 10 } } },
				{ quantity: 2, product: { inventory: { quantity: 8 } } }
			]
		};
		assert.equal(offerAvailableStock(combo), 4);

		const sinStock = {
			items: [
				{ quantity: 1, product: { inventory: { quantity: 5 } } },
				{ quantity: 2, product: { inventory: { quantity: 0 } } }
			]
		};
		assert.equal(offerAvailableStock(sinStock), 0);
	});
});
