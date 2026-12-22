// Run: node --test src/lib/table-sort.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { matchesQuery, sortRows, viewItems } from './table-sort.ts';

const rows = [
	{ name: 'Fernet Branca', qty: 10, at: new Date('2026-12-02') },
	{ name: 'agua', qty: null, at: null },
	{ name: 'Ácido', qty: 2, at: new Date('2026-12-01') },
	{ name: 'Brahma 10', qty: 2.5, at: new Date('2026-12-03') },
	{ name: 'Brahma 9', qty: 30, at: new Date('2026-11-30') }
];
const names = (r: typeof rows) => r.map((x) => x.name);

describe('sortRows', () => {
	it('sorts text case- and accent-insensitive with natural numbers', () => {
		assert.deepEqual(names(sortRows(rows, (r) => r.name, 'asc')), ['Ácido', 'agua', 'Brahma 9', 'Brahma 10', 'Fernet Branca']);
	});

	it('sorts numbers and dates, empty values last in both directions', () => {
		assert.deepEqual(names(sortRows(rows, (r) => r.qty, 'desc')), ['Brahma 9', 'Fernet Branca', 'Brahma 10', 'Ácido', 'agua']);
		assert.deepEqual(names(sortRows(rows, (r) => r.qty, 'asc')), ['Ácido', 'Brahma 10', 'Fernet Branca', 'Brahma 9', 'agua']);
		assert.deepEqual(names(sortRows(rows, (r) => r.at, 'asc')), ['Brahma 9', 'Ácido', 'Fernet Branca', 'Brahma 10', 'agua']);
	});

	it('treats numeric strings (Drizzle numeric columns) as numbers', () => {
		const r = [{ v: '100.5' }, { v: '9' }, { v: '20' }];
		assert.deepEqual(sortRows(r, (x) => x.v, 'asc').map((x) => x.v), ['9', '20', '100.5']);
	});

	it('keeps the original order without a getter and never mutates the input', () => {
		const copy = [...rows];
		assert.deepEqual(sortRows(rows, undefined, 'desc'), rows);
		sortRows(rows, (r) => r.name, 'desc');
		assert.deepEqual(rows, copy);
	});
});

describe('matchesQuery', () => {
	it('matches every word in any field, ignoring case and accents', () => {
		assert.equal(matchesQuery('', 'x'), true);
		assert.equal(matchesQuery('acido', 'Ácido cítrico'), true);
		assert.equal(matchesQuery('brahma 1l', 'BRAHMA', '1L'), true);
		assert.equal(matchesQuery('brahma pepsi', 'BRAHMA 1L'), false);
		assert.equal(matchesQuery('779', null, 7790001), true);
	});
});

describe('viewItems', () => {
	const items = ['Fernet', 'agua', '', 'Brahma'];
	const view = (q: string, sort: 'added' | 'name', dir: 'asc' | 'desc') =>
		viewItems(items, (x) => x, q, sort, dir).map((r) => `${r.index}:${r.item}`);

	it('keeps load order, or newest first, with each row\'s original index', () => {
		assert.deepEqual(view('', 'added', 'asc'), ['0:Fernet', '1:agua', '2:', '3:Brahma']);
		assert.deepEqual(view('', 'added', 'desc'), ['3:Brahma', '2:', '1:agua', '0:Fernet']);
	});

	it('sorts by name, rows without a name last', () => {
		assert.deepEqual(view('', 'name', 'asc'), ['1:agua', '3:Brahma', '0:Fernet', '2:']);
		assert.deepEqual(view('', 'name', 'desc'), ['0:Fernet', '3:Brahma', '1:agua', '2:']);
	});

	it('filters by name but keeps rows still being filled in', () => {
		assert.deepEqual(view('ferne', 'added', 'asc'), ['0:Fernet', '2:']);
	});
});
