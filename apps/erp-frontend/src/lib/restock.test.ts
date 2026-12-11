import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { restockEstimate } from './restock.js';

describe('restockEstimate', () => {
	it('estimates coverage at the rate of the last 30 days and suggests stock for the next 30', () => {
		assert.deepEqual(restockEstimate(60, 15), { coverageDays: 7.5, suggested: 45 });
		assert.deepEqual(restockEstimate(8, 16), { coverageDays: 60, suggested: 0 });
	});

	it('treats negative stock as unavailable and omits coverage without sales', () => {
		assert.deepEqual(restockEstimate(3, -4), { coverageDays: 0, suggested: 3 });
		assert.deepEqual(restockEstimate(0, 20), { coverageDays: null, suggested: 0 });
	});
});
