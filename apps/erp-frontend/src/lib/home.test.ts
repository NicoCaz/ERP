import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isLeftOpen, sameTimeLastWeek, stockAlerts } from './home.ts';

describe('home', () => {
	it('compares today with the same weekday, only up to the same time', () => {
		// 22:30 in Argentina on Dec 21 is already Dec 22 in UTC.
		const { from, to } = sameTimeLastWeek(new Date('2026-12-22T01:30:00Z'));
		assert.equal(from.toISOString(), '2026-12-14T03:00:00.000Z');
		assert.equal(to.toISOString(), '2026-12-15T01:30:00.000Z');
	});

	it('flags a till that was left open, not one closed the next morning', () => {
		const now = new Date('2026-12-22T12:00:00Z');
		assert.equal(isLeftOpen(new Date('2026-12-20T12:25:00Z'), now), true);
		assert.equal(isLeftOpen(new Date('2026-12-21T12:00:00Z'), now), false);
	});

	it('splits what sells into running out and never counted', () => {
		const row = (name: string, o: object) => ({ name, counted: true, soldAtZero: false, sold: 30, coverageDays: 1, ...o });
		const { runningOut, uncounted } = stockAlerts([
			row('two days', { coverageDays: 2 }),
			row('gone', { coverageDays: 0 }),
			row('plenty', { coverageDays: 20 }),
			row('no sales', { sold: 0, coverageDays: null }),
			row('never loaded', { counted: false, coverageDays: 0 }),
			row('wrong zero', { soldAtZero: true, coverageDays: 0 }),
			row('gone, sells more', { coverageDays: 0, sold: 90 })
		]);
		assert.deepEqual(runningOut.map((r) => r.name), ['gone, sells more', 'gone', 'two days']);
		assert.equal(uncounted, 2);
	});
});
