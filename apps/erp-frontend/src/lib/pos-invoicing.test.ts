// Run with: node src/lib/pos-invoicing.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { argentineDayRangeUtc, daysBetweenIso, isIsoDate, todayInArgentina } from './pos-invoicing.js';

describe('argentine day bounds', () => {
	it('a sale at 21:30 AR (00:30 UTC next day) belongs to the AR day, not the next UTC day', () => {
		const sale = new Date('2026-12-11T00:30:00.000Z');
		const { from, to } = argentineDayRangeUtc('2026-12-10');
		assert.equal(from.toISOString(), '2026-12-10T03:00:00.000Z');
		assert.equal(to.toISOString(), '2026-12-11T03:00:00.000Z');
		assert.equal(sale >= from && sale < to, true);
		assert.equal(todayInArgentina(sale), '2026-12-10');
	});

	it('the range end is exclusive: 00:00 AR is the next day', () => {
		const midnight = new Date('2026-12-11T03:00:00.000Z');
		assert.equal(midnight < argentineDayRangeUtc('2026-12-10').to, false);
		assert.equal(todayInArgentina(midnight), '2026-12-11');
	});

	it('rejects invalid dates', () => {
		assert.throws(() => argentineDayRangeUtc('not-a-date'));
	});
});

describe('isIsoDate', () => {
	it('accepts real calendar dates, including leap days', () => {
		assert.equal(isIsoDate('2026-12-18'), true);
		assert.equal(isIsoDate('2028-02-29'), true);
	});

	it('rejects impossible dates and bad formats', () => {
		assert.equal(isIsoDate('2026-02-31'), false);
		assert.equal(isIsoDate('2026-02-29'), false);
		assert.equal(isIsoDate('2026-13-01'), false);
		assert.equal(isIsoDate('2026-1-01'), false);
		assert.equal(isIsoDate('not-a-date'), false);
	});

	it('argentineDayRangeUtc rejects impossible dates', () => {
		assert.throws(() => argentineDayRangeUtc('2026-02-31'));
	});
});

describe('daysBetweenIso', () => {
	it('counts whole days, negative when reversed', () => {
		assert.equal(daysBetweenIso('2026-12-01', '2026-12-18'), 17);
		assert.equal(daysBetweenIso('2026-12-18', '2026-12-18'), 0);
		assert.equal(daysBetweenIso('2026-12-18', '2026-12-01'), -17);
		assert.equal(daysBetweenIso('2026-01-01', '2027-01-01'), 365);
	});
});
