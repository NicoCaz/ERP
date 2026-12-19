// Run: node --test src/lib/checkout-guards.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { hasExactCents, isUuid, requestKeyFor, sameSale, toCents, type SaleShape } from './checkout-guards.ts';

describe('isUuid', () => {
	it('accepts a canonical uuid', () => {
		assert.equal(isUuid('3f2b8c1e-9a4d-4c7e-8b1a-0d2e3f4a5b6c'), true);
	});

	it('rejects 36 dashes and other 36-char strings', () => {
		assert.equal(isUuid('-'.repeat(36)), false);
		assert.equal(isUuid('3f2b8c1e9a4d-4c7e-8b1a-0d2e3f4a5b6c-'), false);
		assert.equal(isUuid('zzzzzzzz-9a4d-4c7e-8b1a-0d2e3f4a5b6c'), false);
	});
});

describe('hasExactCents / toCents', () => {
	it('accepts whole cents and rejects fractions of a cent', () => {
		assert.equal(hasExactCents(10.05), true);
		assert.equal(hasExactCents(0.1 + 0.2), true);
		assert.equal(hasExactCents(1.005), false);
		assert.equal(hasExactCents(Number.NaN), false);
		assert.equal(hasExactCents(Infinity), false);
	});

	it('converts to integer cents', () => {
		assert.equal(toCents(0.1 + 0.2), 30);
		assert.equal(toCents(1234.56), 123456);
	});
});

describe('requestKeyFor', () => {
	let n = 0;
	const newId = () => `id-${++n}`;

	it('keeps the id when retrying the exact same payload', () => {
		const first = requestKeyFor(null, { items: [1], total: 10 }, newId);
		assert.equal(requestKeyFor(first, { items: [1], total: 10 }, newId).id, first.id);
	});

	it('issues a new id when the payload changes', () => {
		const first = requestKeyFor(null, { items: [1], total: 10 }, newId);
		assert.notEqual(requestKeyFor(first, { items: [1, 2], total: 20 }, newId).id, first.id);
	});
});

describe('sameSale', () => {
	const base: SaleShape = {
		channel: 'LOCAL',
		cajaNumber: 2,
		owesInvoice: false,
		items: [
			{ productId: 'p1', quantity: 3, unitPriceCents: 1000 },
			{ productId: 'temp', quantity: 1, unitPriceCents: 500, tempDescription: 'Hielo' },
		],
		payments: [{ method: 'CASH', amountCents: 3500, surchargeCents: 0 }],
	};
	const variant = (patch: Partial<SaleShape>): SaleShape => ({ ...base, ...patch });

	it('matches the same sale regardless of line and payment order, summing split lines', () => {
		assert.equal(
			sameSale(base, variant({
				items: [
					{ productId: 'temp', quantity: 1, unitPriceCents: 500, tempDescription: 'Hielo' },
					{ productId: 'p1', quantity: 1, unitPriceCents: 1000 },
					{ productId: 'p1', quantity: 2, unitPriceCents: 1000 },
				],
			})),
			true,
		);
	});

	it('rejects switching CASH to CARD for the same amount', () => {
		assert.equal(sameSale(base, variant({ payments: [{ method: 'CARD', amountCents: 3500, surchargeCents: 0 }] })), false);
	});

	it('rejects a different card surcharge', () => {
		const card = variant({ payments: [{ method: 'CARD', amountCents: 3850, surchargeCents: 350 }] });
		assert.equal(sameSale(card, variant({ payments: [{ method: 'CARD', amountCents: 3675, surchargeCents: 175 }] })), false);
	});

	it('rejects replacing a temporary item with another of the same amount', () => {
		assert.equal(
			sameSale(base, variant({
				items: [
					{ productId: 'p1', quantity: 3, unitPriceCents: 1000 },
					{ productId: 'temp', quantity: 1, unitPriceCents: 500, tempDescription: 'Carbón' },
				],
			})),
			false,
		);
	});

	it('rejects a mismatch on whether an invoice is owed', () => {
		assert.equal(sameSale(base, variant({ owesInvoice: true })), false);
	});

	it('rejects another register', () => {
		assert.equal(sameSale(base, variant({ cajaNumber: 1 })), false);
	});

	it('binds credit sales to the customer, the surcharge and its reason', () => {
		const credit = variant({ clientId: 'c1', payments: [{ method: 'ACCOUNT', amountCents: 3500, surchargeCents: 0 }] });
		assert.equal(sameSale(credit, { ...credit, clientId: 'c2' }), false);
		const marked = (surchargeCents: number, surchargeReason: string | null): SaleShape =>
			variant({ items: [{ productId: 'p1', quantity: 3, unitPriceCents: 1000, surchargeCents, surchargeReason }] });
		assert.equal(sameSale(marked(200, 'Frío'), marked(200, 'Frío')), true);
		assert.equal(sameSale(marked(200, 'Frío'), marked(300, 'Frío')), false);
		assert.equal(sameSale(marked(200, 'Frío'), marked(200, 'Otro')), false);
		// No surcharge: a stored zero matches a request that omits it.
		assert.equal(sameSale(marked(0, null), variant({ items: [{ productId: 'p1', quantity: 3, unitPriceCents: 1000 }] })), true);
	});

	it('keeps each variable portion apart from the same-amount temp line', () => {
		const portion = variant({ items: [{ productId: 'variable:QUESO-SUELTO', quantity: 1, unitPriceCents: 500 }] });
		assert.equal(sameSale(portion, variant({ items: [{ productId: 'variable:SALAME-SUELTO', quantity: 1, unitPriceCents: 500 }] })), false);
	});
});
