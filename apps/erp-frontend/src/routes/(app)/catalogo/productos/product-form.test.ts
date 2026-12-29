// Sin framework: el repo no tiene runner. Correr con (Node >= 23.5):
//   node "src/routes/(app)/catalogo/productos/product-form.test.ts"
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';

// product-form.ts imports the DB-backed catalog service; stub it so only the schema loads.
registerHooks({
	resolve(specifier, context, next) {
		if (specifier === '$lib/server/catalog') {
			return { url: 'data:text/javascript,export const catalogService = {};', shortCircuit: true };
		}
		return next(specifier, context);
	}
});
const { productSchema, shouldUpdateCost, costFieldValue } = await import('./product-form.ts');

const base = { name: 'Fernet 750', categoryId: 'ed7ebf9c-6aff-4188-ae2f-7a631b6aebe7', unitLabel: 'unidad', minStock: '0' };

describe('productSchema price', () => {
	it('rejects a blank retail price instead of saving $0', () => {
		const r = productSchema.safeParse({ ...base, price: '' });
		assert.equal(r.success, false);
		assert.deepEqual(r.error?.flatten().fieldErrors.price, ['Ingresá el precio minorista']);
	});

	it('rejects a zero retail price', () => {
		const r = productSchema.safeParse({ ...base, price: '0' });
		assert.equal(r.success, false);
		assert.deepEqual(r.error?.flatten().fieldErrors.price, ['El precio debe ser mayor a 0']);
	});

	it('accepts a positive retail price', () => {
		const r = productSchema.safeParse({ ...base, price: '1500' });
		assert.equal(r.success, true);
		assert.equal(r.data?.price, 1500);
	});

	it('still allows a blank wholesale price (left untouched)', () => {
		const r = productSchema.safeParse({ ...base, price: '1500', wholesalePrice: '' });
		assert.equal(r.success, true);
		assert.equal(r.data?.wholesalePrice, undefined);
	});
});

describe('productSchema costPrice', () => {
	it('leaves a blank costPrice untouched (undefined, never $0)', () => {
		const r = productSchema.safeParse({ ...base, price: '2000', costPrice: '' });
		assert.equal(r.success, true);
		assert.equal(r.data?.costPrice, undefined);
		assert.equal(shouldUpdateCost(r.data?.costPrice, 0), false);
	});

	it('rejects a negative costPrice', () => {
		const r = productSchema.safeParse({ ...base, price: '2000', costPrice: '-50' });
		assert.equal(r.success, false);
		assert.deepEqual(r.error?.flatten().fieldErrors.costPrice, ['El costo no puede ser negativo']);
	});

	it('accepts a positive costPrice and only triggers update when it changes', () => {
		const r = productSchema.safeParse({ ...base, price: '2000', costPrice: '650.5' });
		assert.equal(r.success, true);
		assert.equal(r.data?.costPrice, 650.5);
		assert.equal(shouldUpdateCost(r.data?.costPrice, 0), true);
		assert.equal(shouldUpdateCost(r.data?.costPrice, 650.5), false);
		assert.equal(shouldUpdateCost(0, 0), false);
	});

	it('never yields undefined for bound costPrice field (avoids Svelte 5 props_invalid_value)', () => {
		assert.equal(costFieldValue(0), '');
		assert.equal(costFieldValue(null), '');
		assert.equal(costFieldValue(undefined), '');
		assert.equal(costFieldValue(650.5), 650.5);
	});
});
