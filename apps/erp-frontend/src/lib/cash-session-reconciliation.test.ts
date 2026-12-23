// Run: node --test src/lib/cash-session-reconciliation.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { isValidReconciliationAmount, parseReconciliationAmount } from './cash-session-guards.ts';
import { summarizeCajas, summarizeClosings } from './day-report.js';

describe('reconciliation amount guards', () => {
	it('accepts signed whole-cent numbers within numeric(12,2)', () => {
		assert.equal(isValidReconciliationAmount(10000), true);
		assert.equal(isValidReconciliationAmount(-5000.25), true);
		assert.equal(isValidReconciliationAmount(0), true);
		assert.equal(parseReconciliationAmount(' +10000 '), 10000);
		assert.equal(parseReconciliationAmount('-250.50'), -250.5);
		assert.equal(parseReconciliationAmount(6000), 6000);
		assert.equal(parseReconciliationAmount(-5000), -5000);
		assert.equal(Object.is(parseReconciliationAmount('-0'), 0), true);
		assert.equal(Object.is(parseReconciliationAmount(-0), 0), true);
	});

	it('rejects blank strings, null, sub-cent fractions, non-numbers, >2 decimals, and overflow', () => {
		assert.equal(parseReconciliationAmount(null), null);
		assert.equal(parseReconciliationAmount(undefined), null);
		assert.equal(parseReconciliationAmount(''), null);
		assert.equal(parseReconciliationAmount('   '), null);
		assert.equal(parseReconciliationAmount('abc'), null);
		assert.equal(parseReconciliationAmount('10.123'), null);
		assert.equal(parseReconciliationAmount('0.0000001'), null);
		assert.equal(parseReconciliationAmount('1e-7'), null);
		assert.equal(parseReconciliationAmount(0.0000001), null);
		assert.equal(parseReconciliationAmount(10.0000001), null);
		assert.equal(isValidReconciliationAmount(0.0000001), false);
		assert.equal(isValidReconciliationAmount(10.0000001), false);
		assert.equal(parseReconciliationAmount('10000000000'), null);
		assert.equal(isValidReconciliationAmount(Number.NaN), false);
		assert.equal(isValidReconciliationAmount(Number.POSITIVE_INFINITY), false);
	});
});

describe('summarizeClosings with reconciliation', () => {
	it('preserves cashier rawDiff and zeroes shortage totals when reconciled', () => {
		const res = summarizeClosings(
			[
				{
					id: 'sess-caja2',
					status: 'CLOSED',
					openingCash: '10000.00',
					closingCash: '90000.00',
					closedAt: '2026-12-23T22:00:00.000Z',
					user: { username: 'cajero2' },
					reconciliationAmount: '10000.00',
					reconciliationNote: 'Apareció en fajo de $60.000 que tenía $70.000 en caja fuerte',
					reconciledAt: '2026-12-23T23:00:00.000Z',
					reconciledBy: { username: 'marisol' },
					movements: [{ amount: '60000.00', status: 'ACTIVE' }]
				}
			],
			{ 'sess-caja2': 150000 }
		);

		assert.equal(res.rows.length, 1);
		const row = res.rows[0];
		assert.equal(row.id, 'sess-caja2');
		assert.equal(row.expected, 100000);
		assert.equal(row.counted, 90000);
		assert.equal(row.rawDiff, -10000);
		assert.equal(row.reconciliationAmount, 10000);
		assert.equal(row.diff, 0);
		assert.equal(row.reconciliationNote, 'Apareció en fajo de $60.000 que tenía $70.000 en caja fuerte');
		assert.equal(row.reconciledBy, 'marisol');
		assert.deepEqual(res.short, { count: 0, total: 0 });
		assert.deepEqual(res.over, { count: 0, total: 0 });
	});

	it('handles partial shortage, overage cancellation, and note-only (0) reconciliation', () => {
		const res = summarizeClosings(
			[
				{
					id: 's-partial',
					status: 'CLOSED',
					openingCash: '0',
					closingCash: '90000',
					closedAt: '2026-12-23T20:00:00.000Z',
					user: { username: 'cajero1' },
					reconciliationAmount: '6000',
					reconciliationNote: 'Aparecieron 6 mil en el fajo',
					reconciledBy: { username: 'marisol' },
					movements: []
				},
				{
					id: 's-over',
					status: 'CLOSED',
					openingCash: '0',
					closingCash: '55000',
					closedAt: '2026-12-23T21:00:00.000Z',
					user: { username: 'cajero2' },
					reconciliationAmount: '-5000',
					reconciliationNote: 'Cambio extra dejado de caja chica',
					reconciledBy: { username: 'marisol' },
					movements: []
				},
				{
					id: 's-note-only',
					status: 'CLOSED',
					openingCash: '0',
					closingCash: '48000',
					closedAt: '2026-12-23T22:00:00.000Z',
					user: { username: 'cajero2' },
					reconciliationAmount: '0',
					reconciliationNote: 'Faltante confirmado, se descuenta',
					reconciledBy: { username: 'marisol' },
					movements: []
				}
			],
			{ 's-partial': 100000, 's-over': 50000, 's-note-only': 50000 }
		);

		assert.deepEqual(
			res.rows.map((r) => [r.id, r.rawDiff, r.reconciliationAmount, r.diff]),
			[
				['s-partial', -10000, 6000, -4000],
				['s-over', 5000, -5000, 0],
				['s-note-only', -2000, 0, -2000]
			]
		);
		assert.deepEqual(res.short, { count: 2, total: 6000 });
		assert.deepEqual(res.over, { count: 0, total: 0 });
	});

	it('ignores reconciliation fields on OPEN sessions', () => {
		const res = summarizeClosings(
			[
				{
					id: 's-open',
					status: 'OPEN',
					openingCash: '1000',
					closingCash: null,
					closedAt: null,
					reconciliationAmount: '500',
					reconciliationNote: 'should be ignored',
					movements: []
				}
			],
			{ 's-open': 0 }
		);
		assert.equal(res.rows[0].rawDiff, null);
		assert.equal(res.rows[0].diff, null);
		assert.equal(res.rows[0].reconciliationAmount, null);
		assert.equal(res.rows[0].reconciliationNote, null);
	});
});

describe('summarizeCajas with reconciliation', () => {
	const baseSession = {
		id: 's-c2',
		cajaNumber: 2,
		channel: 'LOCAL',
		status: 'CLOSED',
		openingCash: '10000.00',
		closingCash: '90000.00',
		user: { username: 'cajero2' },
		movements: [{ type: 'WITHDRAWAL', amount: '60000.00', status: 'ACTIVE' }],
		sessionCashTotal: 150000
	};

	it('applies reconciliation to difference while exposing rawDifference and notes', () => {
		const summary = summarizeCajas([], [
			{
				...baseSession,
				reconciliationAmount: '10000.00',
				reconciliationNote: 'Apareció en fajo de 60k que tenía 70k',
				reconciledAt: '2026-12-23T23:00:00.000Z',
				reconciledBy: { username: 'marisol' }
			}
		]);
		const caja2 = summary.cajas.find((c) => c.key === 'CAJA_2')!;
		assert.equal(caja2.session?.expectedCash, 100000);
		assert.equal(caja2.session?.rawDifference, -10000);
		assert.equal(caja2.session?.reconciliationAmount, 10000);
		assert.equal(caja2.session?.difference, 0);
		assert.equal(caja2.session?.reconciliations.length, 1);
		assert.equal(caja2.session?.reconciliations[0].note, 'Apareció en fajo de 60k que tenía 70k');
		assert.equal(caja2.session?.reconciliations[0].reconciledBy, 'marisol');
	});

	it('sums reconciliations across multiple closed sessions in the same caja', () => {
		const summary = summarizeCajas([], [
			{
				...baseSession,
				id: 's1',
				reconciliationAmount: '10000.00',
				reconciliationNote: 'Turno mañana en fajo',
				reconciledBy: { username: 'marisol' }
			},
			{
				...baseSession,
				id: 's2',
				closingCash: '98000.00',
				reconciliationAmount: '2000.00',
				reconciliationNote: 'Turno tarde billete doblado',
				reconciledBy: { username: 'nico' }
			}
		]);
		const caja2 = summary.cajas.find((c) => c.key === 'CAJA_2')!;
		assert.equal(caja2.session?.rawDifference, -12000);
		assert.equal(caja2.session?.reconciliationAmount, 12000);
		assert.equal(caja2.session?.difference, 0);
		assert.equal(caja2.session?.reconciliations.length, 2);
	});

	it('keeps unreconciled sessions backwards compatible', () => {
		const summary = summarizeCajas([], [baseSession]);
		const caja2 = summary.cajas.find((c) => c.key === 'CAJA_2')!;
		assert.equal(caja2.session?.rawDifference, -10000);
		assert.equal(caja2.session?.reconciliationAmount, 0);
		assert.equal(caja2.session?.difference, -10000);
		assert.deepEqual(caja2.session?.reconciliations, []);
		assert.equal(caja2.session?.openedDateFrom, null);
		assert.equal(caja2.session?.openedDateTo, null);
	});

	it('exposes Argentine opening date bounds for overnight shifts (including cross-year)', () => {
		const summary = summarizeCajas([], [
			{
				...baseSession,
				id: 's-overnight',
				// 2026-12-31 23:00 ART = 2027-01-01 02:00 UTC
				openedAt: '2027-01-01T02:00:00.000Z',
				closedAt: '2027-01-01T05:00:00.000Z'
			},
			{
				...baseSession,
				id: 's-next-day',
				// 2027-01-01 10:00 ART = 2027-01-01 13:00 UTC
				openedAt: '2027-01-01T13:00:00.000Z',
				closedAt: '2027-01-01T21:00:00.000Z'
			}
		]);
		const caja2 = summary.cajas.find((c) => c.key === 'CAJA_2')!;
		assert.equal(caja2.session?.openedDateFrom, '2026-12-31');
		assert.equal(caja2.session?.openedDateTo, '2027-01-01');
	});
});
