// Run: node --test src/lib/day-report-overnight.test.ts (Node >= 22.6)
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { summarizeCajas, summarizeClosings } from './day-report.js';

// Overnight shift on Caja 1: opened day 1 at 20:00 ART with 1000, closed day 2 at 02:00 ART.
// 500 cash on day 1 (22:00 ART) + 300 cash on day 2 (01:00 ART), 100 withdrawn, 1700 counted.
const session = {
	id: 's1',
	cajaNumber: 1,
	channel: 'LOCAL',
	status: 'CLOSED',
	openingCash: '1000.00',
	closingCash: '1700.00',
	user: { username: 'ana' },
	movements: [{ type: 'WITHDRAWAL', amount: '100.00', status: 'ACTIVE' }]
};

const sale = (orderNumber: number, createdAt: string, amount: string) => ({
	orderNumber,
	createdAt,
	total: amount,
	channel: 'LOCAL',
	cashSessionId: 's1',
	cashSession: session,
	priceTier: { name: 'Minorista', isDefault: true },
	items: [{ quantity: 1, subtotal: amount, unitCost: '0', product: { id: 'p1', name: 'Coca' } }],
	payments: [{ method: 'CASH', amount, surcharge: '0' }],
	invoices: []
});

const day1Sale = sale(1, '2026-12-11T01:00:00.000Z', '500.00'); // 22:00 ART, day 1
const day2Sale = sale(2, '2026-12-11T04:00:00.000Z', '300.00'); // 01:00 ART, day 2

const caja1 = (summary: ReturnType<typeof summarizeCajas>) => summary.cajas.find((c) => c.key === 'CAJA_1')!;

describe('summarizeCajas overnight shift', () => {
	it('balances the shift on both days when sessionCashTotal is given, keeping sales per day', () => {
		const withLifetime = { ...session, sessionCashTotal: 800 };

		const day2 = caja1(summarizeCajas([day2Sale] as any, [withLifetime]));
		assert.equal(day2.salesCount, 1);
		assert.equal(day2.totalRevenue, 300);
		assert.equal(day2.byMethod.CASH.total, 300, 'day 2 sales stay scoped to day 2');
		assert.equal(day2.session?.expectedCash, 1700);
		assert.equal(day2.session?.difference, 0);

		const day1 = caja1(summarizeCajas([day1Sale] as any, [withLifetime]));
		assert.equal(day1.totalRevenue, 500);
		assert.equal(day1.session?.difference, 0);
	});

	it('falls back to the day sales without sessionCashTotal (old callers unchanged)', () => {
		const day2 = caja1(summarizeCajas([day2Sale] as any, [session]));
		assert.equal(day2.session?.expectedCash, 1200);
		assert.equal(day2.session?.difference, 500, 'previous behavior: only the day slice is expected');

		const both = caja1(summarizeCajas([day1Sale, day2Sale] as any, [session]));
		assert.equal(both.session?.expectedCash, 1700);
		assert.equal(both.session?.difference, 0);
	});

	it('ignores a non-finite sessionCashTotal', () => {
		const day2 = caja1(summarizeCajas([day2Sale] as any, [{ ...session, sessionCashTotal: Number.NaN }]));
		assert.equal(day2.session?.expectedCash, 1200);
	});

	it('includes sessionDebtCollected in expectedCash without counting it as sales (overnight and zero-sale)', () => {
		// Overnight shift with 800 lifetime cash sales + 4000 debt collected - 100 withdrawn = 5700 expected.
		const overnightWithDebt = {
			...session,
			closingCash: '5700.00',
			sessionCashTotal: 800,
			sessionDebtCollected: 4000
		};
		const day2 = caja1(summarizeCajas([day2Sale] as any, [overnightWithDebt]));
		assert.equal(day2.salesCount, 1);
		assert.equal(day2.totalRevenue, 300, 'debt collected must not inflate sales revenue');
		assert.equal(day2.byMethod.CASH.total, 300, 'debt collected must stay out of sales CASH method');
		assert.equal(day2.session?.totalDebtCollected, 4000);
		assert.equal(day2.session?.expectedCash, 5700);
		assert.equal(day2.session?.difference, 0);

		// Zero-sale shift that only collected 4000 debt (opening 2000, closing 6000).
		const debtOnlySession = {
			id: 's2',
			cajaNumber: 1,
			channel: 'LOCAL',
			status: 'CLOSED',
			openingCash: '2000.00',
			closingCash: '6000.00',
			user: { username: 'ana' },
			movements: [],
			sessionCashTotal: 0,
			sessionDebtCollected: 4000
		};
		const zeroSalesDay = caja1(summarizeCajas([], [debtOnlySession]));
		assert.equal(zeroSalesDay.salesCount, 0);
		assert.equal(zeroSalesDay.totalRevenue, 0);
		assert.equal(zeroSalesDay.session?.totalDebtCollected, 4000);
		assert.equal(zeroSalesDay.session?.expectedCash, 6000);
		assert.equal(zeroSalesDay.session?.difference, 0);
	});

	it('reports QR debt collections without adding them to expectedCash', () => {
		const day2 = caja1(
			summarizeCajas([day2Sale] as any, [
				{ ...session, sessionCashTotal: 800, sessionDebtCollected: 0, sessionDebtQr: 4000, closingCash: '1700.00' }
			])
		);
		assert.equal(day2.session?.totalDebtQr, 4000);
		assert.equal(day2.session?.totalDebtCollected, 0);
		assert.equal(day2.session?.expectedCash, 1700);
		assert.equal(day2.session?.difference, 0);
	});

	it('ignores a non-finite sessionDebtCollected', () => {
		const day2 = caja1(
			summarizeCajas([day2Sale] as any, [{ ...session, sessionCashTotal: 800, sessionDebtCollected: Number.NaN }])
		);
		assert.equal(day2.session?.totalDebtCollected, 0);
		assert.equal(day2.session?.expectedCash, 1700);
	});
});

describe('summarizeClosings with debt collections', () => {
	it('adds lifetime debt collections to expected cash even with zero cash sales', () => {
		const res = summarizeClosings(
			[
				{
					id: 's-debt-only',
					status: 'CLOSED',
					openingCash: '2000.00',
					closingCash: '6000.00',
					closedAt: '2026-12-19T23:00:00.000Z',
					user: { username: 'ana' },
					movements: []
				},
				{
					id: 's-overnight',
					status: 'CLOSED',
					openingCash: '1000.00',
					closingCash: '5400.00',
					closedAt: '2026-12-19T05:00:00.000Z',
					user: { username: 'ana' },
					movements: [{ amount: '100.00', status: 'ACTIVE' }]
				}
			],
			{ 's-overnight': 500 },
			{ 's-debt-only': 4000, 's-overnight': 4000 }
		);
		assert.deepEqual(
			res.rows.map((r) => [r.expected, r.counted, r.diff]),
			[
				[5400, 5400, 0],
				[6000, 6000, 0]
			]
		);
		assert.deepEqual(res.short, { count: 0, total: 0 });
		assert.deepEqual(res.over, { count: 0, total: 0 });
	});
});
