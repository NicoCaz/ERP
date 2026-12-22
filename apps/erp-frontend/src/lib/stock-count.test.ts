import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { countProgress, countQueue, parseCount } from './stock-count.ts';

const row = (name: string, stock: number | null, sales: number, soldAtZero = false) => ({ id: name, name, stock, sales, soldAtZero });
const rows = [row('coca', 24, 90), row('branca', null, 50), row('hielo', 0, 70, true), row('vino raro', null, 0), row('viejo', 0, 0), row('quilmes', null, 50)];

describe('countQueue', () => {
	it('puts first what sells most among products never loaded or sold with stock at zero', () => {
		assert.deepEqual(countQueue(rows, 'pendientes').map((r) => r.name), ['hielo', 'branca', 'quilmes', 'vino raro']);
	});

	it('drops a product counted at zero until it sells again', () => {
		assert.deepEqual(countQueue([row('gin', 0, 40)], 'pendientes'), []);
		assert.equal(countQueue([row('gin', 0, 40, true)], 'pendientes').length, 1);
	});

	it('lists every product when asked, also by sales', () => {
		assert.deepEqual(countQueue(rows, 'todos').map((r) => r.name), ['coca', 'hielo', 'branca', 'quilmes', 'viejo', 'vino raro']);
	});
});

describe('countProgress', () => {
	it('measures the best sellers only', () => {
		assert.deepEqual(countProgress(rows, 3), { total: 3, loaded: 2 });
	});

	it('ignores products without sales', () => {
		assert.deepEqual(countProgress(rows, 100), { total: 4, loaded: 2 });
	});
});

describe('parseCount', () => {
	it('accepts whole numbers, zero included', () => {
		assert.equal(parseCount(' 24 '), 24);
		assert.equal(parseCount('0'), 0);
	});

	it('never reads an empty or odd value as zero', () => {
		for (const v of ['', '  ', '-1', '2.5', '1e3', 'abc', '1000000', null, undefined]) assert.equal(parseCount(v), null, String(v));
	});
});
