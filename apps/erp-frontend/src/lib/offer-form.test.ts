// Run with (Node >= 22.6): node --test-reporter=tap src/lib/offer-form.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isPositivePrice, onEnter, promoAutoName } from './offer-form.ts';

describe('promoAutoName', () => {
	it('builds "<buy>x<pay> <product>"', () => {
		assert.equal(promoAutoName(3, 2, 'Cerveza'), '3x2 Cerveza');
	});
});

describe('isPositivePrice', () => {
	it('accepts only finite prices above 0', () => {
		assert.equal(isPositivePrice(0.01), true);
		assert.equal(isPositivePrice(0), false);
		assert.equal(isPositivePrice(-5), false);
		assert.equal(isPositivePrice(Number.NaN), false);
	});
});

describe('onEnter', () => {
	it('runs the action and prevents submit on Enter only', () => {
		let calls = 0;
		let prevented = 0;
		const handler = onEnter(() => calls++);
		const event = (key: string) => ({ key, preventDefault: () => prevented++ }) as unknown as KeyboardEvent;
		handler(event('a'));
		assert.deepEqual({ calls, prevented }, { calls: 0, prevented: 0 });
		handler(event('Enter'));
		assert.deepEqual({ calls, prevented }, { calls: 1, prevented: 1 });
	});
});
