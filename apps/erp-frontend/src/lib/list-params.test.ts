// Run: node --test src/lib/list-params.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { listParams } from './list-params.ts';

const parse = (qs: string) => listParams(new URL(`http://x/?${qs}`));

describe('listParams', () => {
	it('defaults to page 1, limit 50, ascending', () => {
		assert.deepEqual(parse(''), { q: '', order: '', desc: false, sort: 'asc', page: 1, limit: 50 });
	});

	it('clamps page to >= 1 and truncates decimals', () => {
		assert.equal(parse('page=-3').page, 1);
		assert.equal(parse('page=2.7').page, 2);
		assert.equal(parse('page=abc').page, 1);
	});

	it('treats non-safe numbers as page 1 and caps huge pages', () => {
		assert.equal(parse('page=1e309').page, 1);
		assert.equal(parse('page=9007199254740993').page, 1);
		assert.equal(parse('page=5000000').page, 1_000_000);
		assert.equal(parse('limit=1e309').limit, 50);
	});

	it('clamps limit to 1..200', () => {
		assert.equal(parse('limit=100000').limit, 200);
		assert.equal(parse('limit=-5').limit, 1);
		assert.equal(parse('limit=25').limit, 25);
	});

	it('only accepts desc as a descending sort', () => {
		assert.equal(parse('sort=desc').sort, 'desc');
		assert.equal(parse('sort=desc').desc, true);
		assert.equal(parse('sort=drop').sort, 'asc');
	});

	it('trims the search query', () => {
		assert.equal(parse('q=%20coca%20').q, 'coca');
	});

	it('reads the sort column from ?order=', () => {
		assert.equal(parse('order=total&sort=desc').order, 'total');
		assert.equal(parse('order=%20').order, '');
		assert.equal(parse('order=__proto__').order, '');
		assert.equal(parse('order=constructor').order, '');
	});
});
