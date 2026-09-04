// Sin framework: el repo no tiene runner. Correr con:
//   node --experimental-strip-types --test src/lib/pos-offers.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

const expect = (actual: unknown) => ({
	toBe: (expected: unknown) => assert.equal(actual, expected),
	toEqual: (expected: unknown) => assert.deepEqual(actual, expected),
	toHaveLength: (n: number) => assert.equal((actual as unknown[]).length, n)
});
import { applyOffersToCart } from './pos-offers.ts';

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
		expect(r.total).toBe(10000);
		expect(r.applied).toEqual([{ offerId: 'o1', name: 'GAMBEL x2', times: 1, discount: 2000 }]);
	});

	it('el sobrante queda a precio de lista', () => {
		const r = applyOffersToCart([line('gambel', 3, 6000)], [gambelX2]);
		expect(r.total).toBe(16000); // 10000 + 6000
		expect(r.lines.find((l) => !l.offerName)?.quantity).toBe(1);
	});

	it('aplica la oferta varias veces', () => {
		const r = applyOffersToCart([line('gambel', 5, 6000)], [gambelX2]);
		expect(r.total).toBe(26000); // 2x10000 + 6000
		expect(r.applied[0].times).toBe(2);
	});

	it('no aplica si falta cantidad', () => {
		const r = applyOffersToCart([line('gambel', 1, 6000)], [gambelX2]);
		expect(r.applied).toHaveLength(0);
		expect(r.total).toBe(6000);
	});

	it('combo de dos productos distintos reparte proporcional y cierra el total', () => {
		const combo = {
			id: 'o2', name: 'Combo', discountType: 'FIXED', totalPrice: '1000',
			items: [{ productId: 'a', quantity: 1 }, { productId: 'b', quantity: 1 }]
		};
		const r = applyOffersToCart([line('a', 1, 900), line('b', 1, 300)], [combo]);
		expect(r.total).toBe(1000);
	});

	// unitPrice va a Decimal(12,2): 1000/3 no es exacto, el ticket cobra 999.99.
	// Pantalla, ticket y venta usan el mismo número, así que no hay descuadre de caja.
	it('PAY_X_GET_Y: 3x2 (con el centavo de redondeo)', () => {
		const promo = {
			id: 'o3', name: '3x2', discountType: 'PAY_X_GET_Y', totalPrice: '0', payQuantity: 2,
			items: [{ productId: 'a', quantity: 3 }]
		};
		expect(applyOffersToCart([line('a', 3, 500)], [promo]).total).toBe(999.99);
	});

	it('PERCENTAGE sobre el precio del carrito', () => {
		const promo = {
			id: 'o4', name: '10% off', discountType: 'PERCENTAGE', totalPrice: '0', discountPercent: '10',
			items: [{ productId: 'a', quantity: 2 }]
		};
		expect(applyOffersToCart([line('a', 2, 1000)], [promo]).total).toBe(1800);
	});

	it('ignora ofertas sin ahorro y deja el monto suelto intacto', () => {
		const sinAhorro = { ...gambelX2, id: 'o5', totalPrice: '12000' };
		const suelto = { product: null, quantity: 1, description: 'Ajuste', unitPrice: 500 };
		const r = applyOffersToCart([line('gambel', 2, 6000), suelto], [sinAhorro]);
		expect(r.applied).toHaveLength(0);
		expect(r.total).toBe(12500);
	});

	it('por defecto las ofertas solo aplican en CASH (efectivo)', () => {
		const rCash = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'CASH');
		expect(rCash.total).toBe(10000);
		expect(rCash.applied).toHaveLength(1);

		// Con tarjeta o QR no aplican ofertas solo efectivo
		const rCard = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'CARD');
		expect(rCard.total).toBe(12000);
		expect(rCard.applied).toHaveLength(0);

		const rQr = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'QR');
		expect(rQr.total).toBe(12000);
		expect(rQr.applied).toHaveLength(0);
	});

	it('oferta configurada con tarjeta o qr aplica si coincide el medio', () => {
		const promoTarjeta = {
			...gambelX2,
			id: 'o-card',
			name: 'GAMBEL x2 Tarjeta',
			paymentMethods: ['CASH', 'CARD']
		};

		const rCard = applyOffersToCart([line('gambel', 2, 6000)], [promoTarjeta], 'CARD');
		expect(rCard.total).toBe(10000);
		expect(rCard.applied).toHaveLength(1);

		// Pero sigue sin aplicar en QR si no está en paymentMethods
		const rQr = applyOffersToCart([line('gambel', 2, 6000)], [promoTarjeta], 'QR');
		expect(rQr.total).toBe(12000);
		expect(rQr.applied).toHaveLength(0);
	});

	it('en cobro SPLIT (mixto) solo aplican ofertas que admitan ambos medios', () => {
		// Solo efectivo -> en SPLIT no aplica
		const rSplitSoloCash = applyOffersToCart([line('gambel', 2, 6000)], [gambelX2], 'SPLIT');
		expect(rSplitSoloCash.total).toBe(12000);
		expect(rSplitSoloCash.applied).toHaveLength(0);

		// Efectivo + Tarjeta -> en SPLIT sí aplica
		const promoAmbas = { ...gambelX2, id: 'o-both', paymentMethods: ['CASH', 'CARD'] };
		const rSplitAmbas = applyOffersToCart([line('gambel', 2, 6000)], [promoAmbas], 'SPLIT');
		expect(rSplitAmbas.total).toBe(10000);
		expect(rSplitAmbas.applied).toHaveLength(1);
	});
});
