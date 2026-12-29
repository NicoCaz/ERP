// Run with: node --test src/lib/commercial-model.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
	backtest,
	buildBusinessHealth,
	buildCommercialInsights,
	cellFactor,
	cleanTrainingDays,
	confidenceFor,
	weekdayFactor,
	type InsightsInput,
	type ModelOrder,
	type TrainingDay
} from './commercial-model.ts';
import { getSpecialDateLabel, isSpecialDate } from './feriados-ar.ts';
import { todayInArgentina } from './pos-invoicing.js';
import type { HourlyWeatherPoint, WeatherResult } from './server/weather.ts';

const day = (start: string, i: number) => new Date(Date.parse(`${start}T00:00:00Z`) + i * 86_400_000).toISOString().slice(0, 10);

function weatherFor(dates: string[], at: (date: string) => { temp: number; wind: number }): Record<string, HourlyWeatherPoint> {
	const out: Record<string, HourlyWeatherPoint> = {};
	for (const date of dates)
		for (let hour = 0; hour < 24; hour++) {
			const hourKey = `${date}T${String(hour).padStart(2, '0')}:00`;
			out[hourKey] = { hourKey, date, hour, precip: 0, rain3h: 0, wmo: 0, ...at(date) };
		}
	return out;
}

const trainingDay = (date: string, orders: number): TrainingDay => {
	const hourly = new Array(24).fill(0);
	hourly[12] = orders;
	return { date, orders, revenue: orders * 1000, hourly };
};

// 42 days with no special dates; every third day of the month is hot and sells double.
const DATES = Array.from({ length: 42 }, (_, i) => day('2027-08-18', i));
const isHot = (date: string) => Number(date.slice(8)) % 3 === 0;
const HOURLY = weatherFor(DATES, (date) => ({ temp: isHot(date) ? 26 : 15, wind: 5 }));
const DAYS = DATES.map((date) => trainingDay(date, isHot(date) ? 20 : 10));

const order = (date: string, extra: Partial<ModelOrder> = {}): ModelOrder => ({
	date,
	hour: 12,
	minute: 0,
	total: 1000,
	isDefaultTier: true,
	items: [],
	...extra
});

const input = (extra: Partial<InsightsInput> = {}): InsightsInput => ({
	segment: 'minorista',
	todayIso: '2026-12-10',
	generatedAt: 'now',
	orders: [],
	weather: { status: 'unavailable', fetchedAt: null, data: null },
	...extra
});

describe('dates', () => {
	it('keeps a 21:30 ART sale (00:30 UTC) on its ART day; the week starts the next one', () => {
		const today = todayInArgentina(new Date('2026-12-11T00:30:00Z'));
		assert.equal(today, '2026-12-10');
		const result = buildCommercialInsights(input({ todayIso: today, orders: [order('2026-12-09'), order(today, { hour: 21 })] }));
		assert.equal(result.historyRange.cleanDays, 1);
		assert.deepEqual(result.week.map((d) => d.date), [1, 2, 3, 4, 5, 6, 7].map((i) => day(today, i)));
	});

	it('knows holidays and commercial days', () => {
		assert.equal(getSpecialDateLabel('2026-12-23'), 'Previa de Navidad');
		assert.equal(getSpecialDateLabel('2027-03-26'), 'Viernes Santo');
		assert.equal(isSpecialDate('2027-02-08'), true);
		assert.equal(isSpecialDate('2026-12-10'), false);
	});

	it('cleans training days: POS cutoff, today and special dates', () => {
		const orders = ['2026-12-04', '2026-12-05', '2026-12-08', '2026-12-10'].map((d) => order(d));
		assert.deepEqual(cleanTrainingDays(orders, '2026-12-10').map((d) => d.date), ['2026-12-05']);
	});
});

describe('model', () => {
	it('shrinks weekday and weather factors', () => {
		assert.equal(weekdayFactor(20, 10, 0), 1);
		assert.equal(weekdayFactor(20, 0, 5), 1);
		assert.ok(Math.abs(weekdayFactor(20, 10, 4) - Math.SQRT2) < 1e-9);
		assert.ok(Math.abs(cellFactor(12, 10, 8) - Math.sqrt(1.2)) < 1e-9);
		assert.equal(cellFactor(100, 10, 50), 1.3);
		assert.equal(cellFactor(0, 10, 3), 0.75);
		assert.equal(cellFactor(10, 0, 3), 1);
	});

	it('walk-forward never reads the future', () => {
		const changed = DAYS.map((d, i) => (i >= 20 ? trainingDay(d.date, 500) : d));
		const before = backtest(DAYS, HOURLY).rows.filter((r) => r.date < DATES[20]);
		const after = backtest(changed, HOURLY).rows.filter((r) => r.date < DATES[20]);
		assert.equal(before.length, 13);
		assert.deepEqual(after, before);
		const at20 = backtest(changed, HOURLY).rows[13];
		assert.equal(at20.dowPred, backtest(DAYS, HOURLY).rows[13].dowPred);
		assert.equal(at20.weatherPred, backtest(DAYS, HOURLY).rows[13].weatherPred);
	});

	it('honesty gate: activates only when weather beats the weekday baseline', () => {
		const good = backtest(DAYS, HOURLY);
		assert.equal(good.active, true);
		assert.ok(good.weatherMae! < good.dowOnlyMae!);
		const flat = backtest(DATES.map((d) => trainingDay(d, 10)), HOURLY);
		assert.equal(flat.active, false);
		assert.deepEqual([flat.lowRel, flat.highRel], [-0.2, 0.2]);
		assert.equal(backtest(DAYS.slice(0, 13), HOURLY).active, false); // 6 backtest days
	});

	const orders = DAYS.flatMap((d) => Array.from({ length: d.orders }, () => order(d.date)));
	const today = day(DATES[41], 1);
	const forecast = (hourlyByKey: Record<string, HourlyWeatherPoint>): WeatherResult => ({
		status: 'ok',
		fetchedAt: 'now',
		data: { hourlyByKey, dailyByDate: {}, dailyList: [] }
	});
	const future = Array.from({ length: 7 }, (_, i) => day(today, i + 1));

	it('applies W only through the gate', () => {
		const hot = { ...HOURLY, ...weatherFor(future, () => ({ temp: 26, wind: 5 })) };
		const active = buildCommercialInsights(input({ todayIso: today, orders, weather: forecast(hot) }));
		assert.equal(active.weatherModel.active, true);
		assert.ok(active.week[0].weatherDeltaPct! > 0);

		const flatOrders = DATES.flatMap((d) => Array.from({ length: 10 }, () => order(d)));
		const off = buildCommercialInsights(input({ todayIso: today, orders: flatOrders, weather: forecast(hot) }));
		assert.equal(off.weatherModel.active, false);
		assert.match(off.weatherModel.reason, /no se aplica/);
		assert.equal(off.week[0].weatherDeltaPct, null);
		assert.deepEqual(off.week[0].projectedOrders, { low: 8, mid: 10, high: 12 });
		assert.deepEqual(off.week[0].projectedRevenue, { low: 8000, mid: 10000, high: 12000 });
	});

	it('an unseen weather cell lowers confidence to baja', () => {
		const known = { ...HOURLY, ...weatherFor(future, () => ({ temp: 26, wind: 5 })) };
		const unseen = { ...HOURLY, ...weatherFor(future, () => ({ temp: 26, wind: 30 })) };
		const run = (h: Record<string, HourlyWeatherPoint>) =>
			buildCommercialInsights(input({ todayIso: today, orders, weather: forecast(h) })).week[0].confidence;
		assert.equal(run(known), 'media');
		assert.equal(run(unseen), 'baja');
	});

	it('special dates carry no projection and raise one holiday alert', () => {
		const result = buildCommercialInsights(input({ todayIso: '2026-12-22', orders: [order('2026-12-21')] }));
		for (const d of result.week.filter((w) => w.specialLabel)) {
			assert.equal(d.projectedOrders, null);
			assert.equal(d.projectedRevenue, null);
			assert.equal(d.weatherDeltaPct, null);
			assert.deepEqual(d.reasons, ['Fecha especial: el patrón normal no aplica']);
		}
		assert.equal(result.week.filter((w) => w.specialLabel).length, 3); // 23, 24, 25
		assert.deepEqual(result.alerts.map((a) => a.kind), ['feriado']);
	});

	it('heat and storm alerts, and ice is produced, never ordered', () => {
		const daily = (date: string, tmax: number, windMax: number) => ({ date, tmax, tmin: 10, rainMm: 0, rainProbMax: 0, windMax, wmo: 0 });
		const dailyByDate = { '2026-12-11': daily('2026-12-11', 31, 10), '2026-12-12': daily('2026-12-12', 18, 30) };
		const result = buildCommercialInsights(
			input({ weather: { status: 'ok', fetchedAt: 'now', data: { hourlyByKey: {}, dailyByDate, dailyList: [] } } })
		);
		assert.deepEqual(result.alerts.map((a) => a.kind), ['hielo', 'clima']);
		assert.equal(result.alerts[0].title, 'Producir hielo extra');
		assert.doesNotMatch(JSON.stringify(result.alerts), /pedir hielo/i);
		assert.deepEqual(buildCommercialInsights(input()).alerts, []);
	});

	it('caps confidence', () => {
		const base = { cleanDays: 100, dowDays: 12, unseenCell: false, targetDate: '2027-04-10', januaryDays: 0, dayIndex: 0, weatherActive: true };
		assert.equal(confidenceFor(base), 'alta');
		assert.equal(confidenceFor({ ...base, targetDate: '2027-01-10', januaryDays: 13 }), 'baja');
		assert.equal(confidenceFor({ ...base, targetDate: '2027-01-20', januaryDays: 14 }), 'alta');
		assert.equal(confidenceFor({ ...base, cleanDays: 27 }), 'baja');
		assert.equal(confidenceFor({ ...base, dowDays: 2 }), 'baja');
		assert.equal(confidenceFor({ ...base, cleanDays: 69 }), 'media');
		assert.equal(confidenceFor({ ...base, cleanDays: 70 }), 'alta');
		assert.equal(confidenceFor({ ...base, dayIndex: 4 }), 'media');
	});
});

describe('buildBusinessHealth', () => {
	const todayIso = '2026-12-29';
	const orders: ModelOrder[] = [
		// Previous 7 complete days (Dec 15..21)
		{
			date: '2026-12-18',
			hour: 15,
			minute: 0,
			total: 100_000,
			isDefaultTier: true,
			items: [{ productId: 'cerv1', name: 'Palermo 1L', categoryName: 'Cervezas', sku: '100', qty: 20, unitPrice: 5000, unitCost: 0, subtotal: 100_000 }]
		},
		// Last 7 complete days (Dec 22..28): retail + wholesale + loss item + ajuste
		{
			date: '2026-12-24',
			hour: 16,
			minute: 0,
			total: 150_000,
			isDefaultTier: true,
			items: [
				{ productId: 'whisky1', name: 'Fernet 750', categoryName: 'Aperitivos', sku: '200', qty: 10, unitPrice: 10_000, unitCost: 9200, subtotal: 100_000 },
				{ productId: 'ajuste', name: 'Monto Ajuste', categoryName: 'Sistema', sku: 'MONTO-AJUSTE', qty: 1, unitPrice: 50_000, unitCost: 0, subtotal: 50_000 }
			]
		},
		{
			date: '2026-12-26',
			hour: 12,
			minute: 0,
			total: 100_000,
			isDefaultTier: false,
			items: [
				{ productId: 'cerv2', name: 'Stella 1L', categoryName: 'Cervezas', sku: '300', qty: 10, unitPrice: 8000, unitCost: 6000, subtotal: 80_000 },
				{ productId: 'loss1', name: 'Coca 354ml', categoryName: 'Gaseosas', sku: '400', qty: 10, unitPrice: 2000, unitCost: 2200, subtotal: 20_000 }
			]
		},
		// Partial today (Dec 29) — excluded from 7d pulse, included in 30d totals
		{
			date: '2026-12-29',
			hour: 10,
			minute: 0,
			total: 10_000,
			isDefaultTier: true,
			items: [{ productId: 'cerv1', name: 'Palermo 1L', categoryName: 'Cervezas', sku: '100', qty: 2, unitPrice: 5000, unitCost: 0, subtotal: 10_000 }]
		}
	];

	it('separates SUPPLIERS from operating expenses, flags leaks and reconciles cash sessions', () => {
		const h = buildBusinessHealth({
			todayIso,
			orders,
			expenses: [
				{ date: '2026-12-20', category: 'SALARIES', amount: 15_000 },
				{ date: '2026-12-22', category: 'SUPPLIERS', amount: 80_000 }
			],
			closedSessions: [
				// opening 10k + cash 50k + debt 5k - withdrawn 15k = 50k expected; closing 48k -> -2k
				{ channel: 'LOCAL', cajaNumber: 1, openingCash: 10_000, closingCash: 48_000, cashSales: 50_000, debtCollected: 5_000, withdrawn: 15_000 },
				// opening 10k + cash 20k = 30k expected; closing 30k -> exact
				{ channel: 'LOCAL', cajaNumber: 2, openingCash: 10_000, closingCash: 30_000, cashSales: 20_000, debtCollected: 0, withdrawn: 0 }
			],
			currentAvgCosts: { cerv1: 0, whisky1: 9200, cerv2: 6000, loss1: 2200 }
		});

		assert.equal(h.pulse.last7d.revenue, 250_000);
		assert.equal(h.pulse.prev7d.revenue, 100_000);
		assert.equal(h.pulse.revenueDeltaPct, 150);
		assert.equal(h.pulse.retailSharePct, 60);
		assert.equal(h.pulse.wholesaleSharePct, 40);

		assert.equal(h.pulse.month30d.operatingExpenses, 15_000);
		assert.equal(h.pulse.month30d.supplierExpenses, 80_000);
		assert.equal(h.pulse.month30d.knownCostRevenue, 200_000);
		assert.equal(h.pulse.month30d.knownGrossProfit, 26_000);
		assert.equal(h.pulse.month30d.knownMarginPct, 13);
		assert.equal(h.pulse.month30d.estimatedNetOperating, 11_000);

		assert.equal(h.leaks.zeroCostRevenue, 110_000);
		assert.equal(h.leaks.ajusteRevenue, 50_000);
		assert.equal(h.leaks.blindRevenue, 160_000);
		assert.deepEqual(h.leaks.zeroCostProducts.map((p) => p.productId), ['cerv1']);
		assert.deepEqual(h.leaks.lowMarginProducts.map((p) => p.productId), ['loss1', 'whisky1']);

		assert.equal(h.categories[0].category, 'Cervezas');
		assert.equal(h.categories[0].grossProfit, 20_000);

		assert.equal(h.cash.totalTurns, 2);
		assert.equal(h.cash.exactTurns, 1);
		assert.equal(h.cash.shortTurns, 1);
		assert.equal(h.cash.netDiff, -2000);
	});
});
