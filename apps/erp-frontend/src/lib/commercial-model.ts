// Pure commercial model: no DB, no $lib imports, so node --test and the UI can import it.
import { getSpecialDateLabel, isSpecialDate } from './feriados-ar.ts';
import type { HourlyWeatherPoint, WeatherResult } from './server/weather.ts';

export type Segment = 'minorista' | 'todo';
export type Band = { low: number; mid: number; high: number };
export type Confidence = 'baja' | 'media' | 'alta';

export type DayProjection = {
	date: string;
	dow: number; // 0=Dom .. 6=Sab
	tmax: number | null;
	tmin: number | null;
	rainMm: number | null;
	rainProbMax: number | null;
	windMax: number | null;
	wmo: number | null;
	specialLabel: string | null;
	normalDowOrders: number | null;
	projectedOrders: Band | null;
	projectedRevenue: Band | null;
	weatherDeltaPct: number | null; // null if special, unavailable, or weatherModelActive=false
	confidence: Confidence;
	reasons: string[];
	categorySignals: { category: string; deltaPct: number; days: number }[];
};

export type OperationalAlert = {
	date: string;
	title: string;
	reason: string;
	confidence: Confidence;
	kind: 'hielo' | 'stock' | 'feriado' | 'clima';
	ctaLabel: string;
	ctaHref: string;
};

export type WeatherMatrixCell = {
	tempBucket: 'calor' | 'fresco'; // >=22C vs <22C
	windBucket: 'calmo' | 'viento'; // <18 km/h vs >=18 km/h
	label: string;
	effectPct: number | null; // null if days < 3
	ordersPerHour: number;
	days: number;
	hours: number;
	orders: number;
};

export type DrinkShiftItem = {
	condition: 'lluvia' | 'calor';
	category: string;
	basePct: number;
	pct: number;
	deltaPct: number; // relative % change ((pct - basePct) / basePct * 100)
	orders: number;
	days: number;
};

export type ProductTimeLift = {
	productId: string;
	name: string;
	sharePct: number;
	baselinePct: number;
	lift: number;
	orders: number;
	avgHour: string; // 'HH:MM'
};

export type InvisibleCombo = {
	productIds: string[];
	names: string[];
	/** Product whose buyers show the reported `confidencePct` of adding the companion(s). */
	anchorName: string;
	companionNames: string[];
	orders: number;
	distinctDays: number;
	supportPct: number;
	confidencePct: number; // best directional P(B|A) for pairs, or min-item conditional for triplets
	lift: number;
	suggestedName: string;
	isCounterPrompt: boolean;
	promptNote?: string;
};

export type CommercialInsights = {
	generatedAt: string;
	segment: Segment;
	historyRange: { from: string | null; to: string | null; totalDays: number; cleanDays: number };
	weather: { status: 'ok' | 'stale' | 'unavailable'; fetchedAt: string | null; attribution: string };
	weatherModel: {
		active: boolean;
		reason: string;
		backtestDays: number;
		dowOnlyMae: number | null;
		weatherMae: number | null;
	};
	alerts: OperationalAlert[]; // max 3
	week: DayProjection[]; // D+1..D+7 (ART)
	combos: InvisibleCombo[];
	patterns: {
		dow: { dow: number; medianOrders: number; medianRevenue: number; days: number }[];
		hours: { hour: number; avgOrders: number; avgRevenue: number }[]; // hours 9..23
		vampire: ProductTimeLift[]; // >= 19:00 ART
		early: ProductTimeLift[]; // < 15:00 ART
	};
	weatherInsights: {
		matrix: WeatherMatrixCell[];
		tempBuckets: { label: string; effectPct: number | null; hours: number; orders: number; days: number }[];
		drinkShift: DrinkShiftItem[];
	};
};

export type ModelItem = { productId: string; name: string; categoryName: string };
export type ModelOrder = {
	date: string; // ART 'YYYY-MM-DD'
	hour: number; // ART
	minute: number;
	total: number;
	isDefaultTier: boolean;
	items: ModelItem[];
};
export type Basket = { date: string; total: number; productIds: string[] };
export type CatalogProduct = { id: string; name: string; categoryName: string; isActive: boolean };
export type ComboOffer = { productIds: string[] };

export type InsightsInput = {
	segment: Segment;
	todayIso: string; // ART
	generatedAt: string;
	orders: ModelOrder[];
	baskets: Basket[]; // retail only
	products: CatalogProduct[];
	comboOffers: ComboOffer[]; // active offers of type COMBO
	weather: WeatherResult;
};

export const FULL_POS_START = '2026-12-05'; // earlier days were partial POS adoption
const ATTRIBUTION = 'Weather data by Open-Meteo.com (CC BY 4.0)';
const OPEN_HOURS = Array.from({ length: 15 }, (_, i) => i + 9);
const DOW_NAMES = ['domingo', 'lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado'];

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const round1 = (n: number) => Math.round(n * 10) / 10;
const dowOf = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
const isWeekend = (date: string) => {
	const d = dowOf(date);
	return d === 5 || d === 6; // Fri-Sat are the high-volume nights in Sede de Bebidas
};
const addDays = (date: string, n: number) =>
	new Date(Date.parse(`${date}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const norm = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function quantile(xs: number[], q: number): number {
	const s = [...xs].sort((a, b) => a - b);
	const pos = (s.length - 1) * q;
	const lo = Math.floor(pos);
	return s.length ? s[lo] + (s[Math.ceil(pos)] - s[lo]) * (pos - lo) : 0;
}
const median = (xs: number[]) => quantile(xs, 0.5);

// --- Baseline + weather model ---

export type TrainingDay = {
	date: string;
	orders: number;
	revenue: number;
	hourly: number[]; // orders per hour 0..23
};
type HourlyWeather = Record<string, HourlyWeatherPoint>;
type CellId = 'calor-calmo' | 'calor-viento' | 'fresco-calmo' | 'fresco-viento';

const cellOf = (w: HourlyWeatherPoint): CellId =>
	`${w.temp >= 22 ? 'calor' : 'fresco'}-${w.wind < 18 ? 'calmo' : 'viento'}`;
const weatherAt = (hourly: HourlyWeather, date: string, hour: number): HourlyWeatherPoint | undefined =>
	hourly[`${date}T${String(hour).padStart(2, '0')}:00`];

/** Weekday median shrunk towards the overall median: D = exp(n/(n+4) * ln(median_dow / M)). */
export function weekdayFactor(medianDow: number, overall: number, n: number): number {
	if (n === 0 || overall <= 0) return 1;
	return Math.exp((n / (n + 4)) * Math.log(medianDow / overall));
}

/** Observed/expected ratio shrunk by distinct days and clamped to [0.75, 1.30]. */
export function cellFactor(actual: number, expected: number, days: number): number {
	if (days === 0 || expected <= 0) return 1;
	const raw = Math.exp((days / (days + 8)) * Math.log(actual / expected));
	return Math.min(1.3, Math.max(0.75, raw));
}

type Stats = { orders: number; hours: number; days: number; expected: number };

/** Day-hour observations grouped by a weather key; `expected` controls for (isWeekend, hour). */
function weatherStats(days: TrainingDay[], hourly: HourlyWeather, keyOf: (w: HourlyWeatherPoint) => string) {
	const slot = new Map<string, { orders: number; n: number }>();
	for (const day of days) {
		for (const h of OPEN_HOURS) {
			if (!weatherAt(hourly, day.date, h)) continue;
			const key = `${isWeekend(day.date)}-${h}`;
			const s = slot.get(key) ?? { orders: 0, n: 0 };
			s.orders += day.hourly[h];
			s.n++;
			slot.set(key, s);
		}
	}
	const stats = new Map<string, Stats & { dates: Set<string> }>();
	for (const day of days) {
		for (const h of OPEN_HOURS) {
			const w = weatherAt(hourly, day.date, h);
			if (!w) continue;
			const key = keyOf(w);
			const s = stats.get(key) ?? { orders: 0, hours: 0, days: 0, expected: 0, dates: new Set<string>() };
			const base = slot.get(`${isWeekend(day.date)}-${h}`)!;
			s.orders += day.hourly[h];
			s.expected += base.orders / base.n;
			s.hours++;
			s.dates.add(day.date);
			s.days = s.dates.size;
			stats.set(key, s);
		}
	}
	return stats;
}

function fit(days: TrainingDay[], hourly: HourlyWeather) {
	const M = median(days.map((d) => d.orders));
	const Mrev = median(days.map((d) => d.revenue));
	const byDow = Array.from({ length: 7 }, (_, dow) => days.filter((d) => dowOf(d.date) === dow));
	const D = byDow.map((ds) => weekdayFactor(median(ds.map((d) => d.orders)), M, ds.length));
	const Drev = byDow.map((ds) => weekdayFactor(median(ds.map((d) => d.revenue)), Mrev, ds.length));
	const openTotal = sum(days.map((d) => sum(OPEN_HOURS.map((h) => d.hourly[h]))));
	const H = OPEN_HOURS.map((h) => (openTotal ? sum(days.map((d) => d.hourly[h])) / openTotal : 1 / OPEN_HOURS.length));
	const cells = weatherStats(days, hourly, cellOf);

	/** Hour-share weighted cell factor for a date; null when there is no hourly weather. */
	function dayWeather(date: string): { factor: number; unseen: boolean } | null {
		let factor = 0;
		let unseen = false;
		let covered = false;
		OPEN_HOURS.forEach((h, i) => {
			const w = weatherAt(hourly, date, h);
			const s = w && cells.get(cellOf(w));
			if (w) covered = true;
			if (w && !s && H[i] > 0) unseen = true;
			factor += H[i] * (s ? cellFactor(s.orders, s.expected, s.days) : 1);
		});
		return covered ? { factor, unseen } : null;
	}

	return {
		orders: (dow: number) => M * D[dow],
		revenue: (dow: number) => Mrev * Drev[dow],
		dowDays: (dow: number) => byDow[dow].length,
		dayWeather
	};
}

/**
 * Rolling walk-forward: each day is predicted only from earlier days (needs >= 7 of them).
 * The honesty gate turns the weather factor on only if it beats the weekday-only MAE.
 */
export function backtest(cleanDays: TrainingDay[], hourly: HourlyWeather) {
	const days = [...cleanDays].sort((a, b) => a.date.localeCompare(b.date));
	const rows: { date: string; actual: number; dowPred: number; weatherPred: number }[] = [];
	for (let i = 7; i < days.length; i++) {
		const model = fit(days.slice(0, i), hourly);
		const w = model.dayWeather(days[i].date);
		if (!w) continue;
		const dowPred = model.orders(dowOf(days[i].date));
		rows.push({ date: days[i].date, actual: days[i].orders, dowPred, weatherPred: dowPred * w.factor });
	}
	const mae = (pick: (r: (typeof rows)[number]) => number) =>
		rows.length ? sum(rows.map((r) => Math.abs(r.actual - pick(r)))) / rows.length : null;
	const dowOnlyMae = mae((r) => r.dowPred);
	const weatherMae = mae((r) => r.weatherPred);
	const active = rows.length >= 7 && weatherMae! < dowOnlyMae!;
	const relErrors = rows.flatMap((r) => {
		const pred = active ? r.weatherPred : r.dowPred;
		return pred > 0 ? [(r.actual - pred) / pred] : [];
	});
	const reason = active
		? 'El clima mejoró el pronóstico en la validación histórica.'
		: rows.length < 7
			? `Historial insuficiente para validar el clima (${rows.length} de 7 días).`
			: 'El clima no mejora el patrón por día de semana; no se aplica.';
	return {
		rows,
		active,
		reason,
		backtestDays: rows.length,
		dowOnlyMae,
		weatherMae,
		lowRel: Math.min(quantile(relErrors, 0.1), -0.2),
		highRel: Math.max(quantile(relErrors, 0.9), 0.2)
	};
}

export function confidenceFor(c: {
	cleanDays: number;
	dowDays: number;
	unseenCell: boolean;
	targetDate: string;
	januaryDays: number;
	dayIndex: number; // 0 = tomorrow
	weatherActive: boolean;
}): Confidence {
	const januaryBlind = c.targetDate.slice(5, 7) === '01' && c.januaryDays < 14;
	if (c.cleanDays < 28 || c.dowDays < 3 || c.unseenCell || januaryBlind) return 'baja';
	if (c.cleanDays >= 70 && c.dowDays >= 8 && c.weatherActive && c.dayIndex < 4) return 'alta';
	return 'media';
}

export function cleanTrainingDays(orders: ModelOrder[], todayIso: string): TrainingDay[] {
	const byDate = new Map<string, TrainingDay>();
	for (const o of orders) {
		if (o.date < FULL_POS_START || o.date >= todayIso || isSpecialDate(o.date)) continue;
		let day = byDate.get(o.date);
		if (!day) byDate.set(o.date, (day = { date: o.date, orders: 0, revenue: 0, hourly: new Array(24).fill(0) }));
		day.orders++;
		day.revenue += o.total;
		day.hourly[o.hour]++;
	}
	return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

// --- Drinks, combos, patterns ---

export function drinkCategory(categoryName: string, productName: string): string | null {
	const text = norm(`${categoryName} ${productName}`);
	if (/\bhielo\b/.test(text)) return 'Hielo';
	if (/\b(vinos?|malbec|cabernet|torrontes|chardonnay|sauvignon|bonarda|merlot|syrah)\b/.test(text)) {
		if (/\b(blanco|dulce|rosado|rose|torrontes|chardonnay|sauvignon)\b/.test(text)) return 'Vino blanco/dulce';
		return 'Vino tinto';
	}
	if (/\bcervezas?\b/.test(text)) return 'Cervezas';
	if (/\b(gaseosas?|coca|sprite|fanta|pepsi)\b/.test(text)) return 'Gaseosas';
	if (/\balmacen\b/.test(text)) return 'Almacén';
	return null;
}

const DRINKS = ['Vino tinto', 'Vino blanco/dulce', 'Cervezas', 'Gaseosas', 'Almacén', 'Hielo'];

function drinkShift(orders: ModelOrder[], hourly: HourlyWeather): DrinkShiftItem[] {
	const tagged = orders.flatMap((o) => {
		const w = weatherAt(hourly, o.date, o.hour);
		if (!w) return [];
		const cats = new Set(o.items.map((i) => drinkCategory(i.categoryName, i.name)));
		return [{ w, date: o.date, cats }];
	});
	const conditions = [
		{ condition: 'lluvia' as const, hit: (w: HourlyWeatherPoint) => w.rain3h >= 1, base: (w: HourlyWeatherPoint) => w.rain3h === 0 },
		{ condition: 'calor' as const, hit: (w: HourlyWeatherPoint) => w.temp >= 25, base: (w: HourlyWeatherPoint) => w.temp < 19 }
	];
	return conditions.flatMap(({ condition, hit, base }) => {
		const hits = tagged.filter((t) => hit(t.w));
		const bases = tagged.filter((t) => base(t.w));
		if (hits.length < 5 || !bases.length) return [];
		const days = new Set(hits.map((t) => t.date)).size;
		return DRINKS.flatMap((category) => {
			const n = hits.filter((t) => t.cats.has(category)).length;
			const basePct = (bases.filter((t) => t.cats.has(category)).length / bases.length) * 100;
			if (basePct === 0) return [];
			const pct = (n / hits.length) * 100;
			return [{ condition, category, basePct: round1(basePct), pct: round1(pct), deltaPct: round1(((pct - basePct) / basePct) * 100), orders: n, days }];
		});
	});
}

const isIce = (name: string) => /\bhielo\b/.test(norm(name));
const isBundle = (name: string) => /^(combo|promo)\s/.test(norm(name));
const nameTokens = (name: string) =>
	norm(name)
		.split(/[^a-z]+/)
		.filter((t) => t.length >= 4);
const setKey = (ids: string[]) => [...ids].sort().join('|');

export function mineCombos(baskets: Basket[], products: CatalogProduct[], comboOffers: ComboOffer[]): InvisibleCombo[] {
	const byId = new Map(products.map((p) => [p.id, p]));
	const itemCount = new Map<string, number>();
	const sets = new Map<string, { ids: string[]; orders: number; dates: Set<string> }>();
	let total = 0;

	for (const basket of baskets) {
		if (basket.total <= 10) continue;
		const distinct = [...new Set(basket.productIds)].filter((id) => {
			const p = byId.get(id);
			return p && p.categoryName !== 'Sistema';
		});
		if (distinct.length < 2 || distinct.length > 10) continue;
		total++;
		const ids = distinct.filter((id) => !isBundle(byId.get(id)!.name)).sort();
		for (const id of ids) itemCount.set(id, (itemCount.get(id) ?? 0) + 1);
		const add = (combo: string[]) => {
			const key = combo.join('|');
			let s = sets.get(key);
			if (!s) sets.set(key, (s = { ids: combo, orders: 0, dates: new Set() }));
			s.orders++;
			s.dates.add(basket.date);
		};
		for (let a = 0; a < ids.length; a++)
			for (let b = a + 1; b < ids.length; b++) {
				add([ids[a], ids[b]]);
				for (let c = b + 1; c < ids.length; c++) add([ids[a], ids[b], ids[c]]);
			}
	}

	const covered = new Set(comboOffers.map((o) => setKey([...new Set(o.productIds)])));
	// Existing bundles that include ice, either as an offer or as a COMBO/PROMO product.
	const icedOffers = comboOffers.filter((o) => o.productIds.some((id) => isIce(byId.get(id)?.name ?? '')));
	const icedProducts = products
		.filter((p) => p.isActive && isBundle(p.name) && isIce(p.name))
		.map((p) => new Set(nameTokens(p.name)));

	const combos: (InvisibleCombo & { score: number })[] = [];
	for (const [key, s] of sets) {
		const pair = s.ids.length === 2;
		if (s.orders < (pair ? 8 : 5) || s.dates.size < 3 || covered.has(key)) continue;
		const counts = s.ids.map((id) => itemCount.get(id)!);
		const lift = s.orders / total / counts.reduce((acc, c) => acc * (c / total), 1);
		if (lift < (pair ? 2 : 10)) continue;
		const names = s.ids.map((id) => byId.get(id)!.name);
		const anchorIdx = pair
			? counts.indexOf(Math.min(...counts))
			: counts.indexOf(Math.max(...counts));
		const anchorName = names[anchorIdx];
		const companionNames = names.filter((_, i) => i !== anchorIdx);
		const isCounterPrompt =
			!names.some(isIce) &&
			(icedOffers.some((o) => s.ids.every((id) => o.productIds.includes(id))) ||
				icedProducts.some((tokens) => names.every((n) => nameTokens(n).some((t) => tokens.has(t)))));
		combos.push({
			productIds: s.ids,
			names,
			anchorName,
			companionNames,
			orders: s.orders,
			distinctDays: s.dates.size,
			supportPct: round1((s.orders / total) * 100),
			// pairs: best direction; triplets: weakest single-item conditional
			confidencePct: round1((s.orders / counts[anchorIdx]) * 100),
			lift: round1(lift),
			suggestedName: `Combo ${names.join(' + ')}`,
			isCounterPrompt,
			...(isCounterPrompt ? { promptNote: 'Ofrecer bolsa de hielo en caja' } : {}),
			score: s.orders * Math.log2(lift)
		});
	}
	return combos
		.sort((a, b) => b.score - a.score)
		.slice(0, 12)
		.map(({ score: _score, ...combo }) => combo);
}

function timeLifts(orders: ModelOrder[], inWindow: (o: ModelOrder) => boolean): ProductTimeLift[] {
	const windowOrders = orders.filter(inWindow);
	const stats = new Map<string, { name: string; all: number; inside: number; minutesAll: number }>();
	for (const o of orders) {
		const inside = inWindow(o);
		const items = new Map(o.items.filter((i) => i.categoryName !== 'Sistema').map((i) => [i.productId, i.name]));
		for (const [id, name] of items) {
			const s = stats.get(id) ?? { name, all: 0, inside: 0, minutesAll: 0 };
			s.all++;
			s.minutesAll += o.hour * 60 + o.minute;
			if (inside) s.inside++;
			stats.set(id, s);
		}
	}
	if (!windowOrders.length || !orders.length) return [];
	const baseline = windowOrders.length / orders.length;
	const minAll = orders.length >= 200 ? 15 : 5;
	return [...stats]
		.flatMap(([productId, s]) => {
			if (s.all < minAll || s.inside < 5) return [];
			const share = s.inside / s.all;
			const lift = share / baseline;
			if (lift < 1.2) return [];
			const avg = Math.round(s.minutesAll / s.all);
			const avgHour = `${String(Math.floor(avg / 60)).padStart(2, '0')}:${String(avg % 60).padStart(2, '0')}`;
			return [{ productId, name: s.name, sharePct: round1(share * 100), baselinePct: round1(baseline * 100), lift: round1(lift), orders: s.inside, avgHour }];
		})
		.sort((a, b) => b.orders * Math.log2(b.lift) - a.orders * Math.log2(a.lift))
		.slice(0, 8);
}

function buildMatrix(days: TrainingDay[], hourly: HourlyWeather) {
	const toRow = (s: Stats | undefined) => ({
		effectPct: s && s.days >= 3 ? round1((cellFactor(s.orders, s.expected, s.days) - 1) * 100) : null,
		days: s?.days ?? 0,
		hours: s?.hours ?? 0,
		orders: s?.orders ?? 0
	});
	const cells = weatherStats(days, hourly, cellOf);
	const matrix: WeatherMatrixCell[] = (['calor', 'fresco'] as const).flatMap((tempBucket) =>
		(['calmo', 'viento'] as const).map((windBucket) => {
			const row = toRow(cells.get(`${tempBucket}-${windBucket}`));
			return {
				tempBucket,
				windBucket,
				label: `${tempBucket === 'calor' ? 'Calor' : 'Fresco'} + ${windBucket === 'calmo' ? 'Calmo' : 'Viento'}`,
				ordersPerHour: row.hours ? round1(row.orders / row.hours) : 0,
				...row
			};
		})
	);
	const labels = ['Menos de 19°C', '19–25°C', '25–28°C', '28°C o más'];
	const temps = weatherStats(days, hourly, (w) => labels[w.temp < 19 ? 0 : w.temp < 25 ? 1 : w.temp < 28 ? 2 : 3]);
	return { matrix, tempBuckets: labels.map((label) => ({ label, ...toRow(temps.get(label)) })) };
}

function buildAlerts(week: DayProjection[], shift: DrinkShiftItem[]): OperationalAlert[] {
	const alerts: OperationalAlert[] = [];
	const specials = week.filter((d) => d.specialLabel);
	if (specials.length)
		alerts.push({
			date: specials[0].date,
			title: 'Fechas especiales en los próximos 7 días',
			reason: specials.map((d) => `${d.specialLabel} (${d.date.slice(8)}/${d.date.slice(5, 7)})`).join(', '),
			confidence: 'alta',
			kind: 'feriado',
			ctaLabel: 'Ver reposición',
			ctaHref: '/inventario/reposicion'
		});
	const findDay = (pred: (d: DayProjection) => boolean) =>
		week.find((d) => !d.specialLabel && pred(d)) ?? week.find(pred);
	const heat = findDay((d) => d.tmax !== null && d.tmax >= 28 && d.windMax !== null && d.windMax < 22);
	if (heat)
		alerts.push({
			date: heat.date,
			title: 'Producir hielo extra',
			reason: `Máxima de ${Math.round(heat.tmax!)}°C con poco viento el ${DOW_NAMES[heat.dow]}.`,
			confidence: heat.confidence,
			kind: 'hielo',
			ctaLabel: 'Ver inventario',
			ctaHref: '/inventario'
		});
	const storm = findDay((d) => (d.windMax ?? 0) >= 25 || (d.rainMm ?? 0) >= 8);
	if (storm) {
		const rainy = (storm.rainMm ?? 0) >= 8;
		let rainDetail = 'puede cambiar el mix de bebidas y conviene no producir hielo de más.';
		if (rainy) {
			const rainShifts = shift.filter((s) => s.condition === 'lluvia' && s.days >= 3 && Math.abs(s.deltaPct) >= 10);
			const topUp = [...rainShifts].filter((s) => s.deltaPct > 0).sort((a, b) => b.deltaPct - a.deltaPct)[0];
			const topDown = [...rainShifts].filter((s) => s.deltaPct < 0).sort((a, b) => a.deltaPct - b.deltaPct)[0];
			if (topUp && topDown) {
				rainDetail = `en días previos subió ${topUp.category.toLowerCase()} (+${Math.round(topUp.deltaPct)}%) y bajó ${topDown.category.toLowerCase()} (${Math.round(topDown.deltaPct)}%).`;
			} else if (topUp) {
				rainDetail = `en días previos subió ${topUp.category.toLowerCase()} (+${Math.round(topUp.deltaPct)}%).`;
			}
		}
		alerts.push({
			date: storm.date,
			title: rainy ? 'Lluvia fuerte: cambia la mezcla' : 'Viento fuerte: cambia la demanda',
			reason: rainy
				? `${Math.round(storm.rainMm!)} mm el ${DOW_NAMES[storm.dow]}: ${rainDetail}`
				: `Viento de hasta ${Math.round(storm.windMax!)} km/h el ${DOW_NAMES[storm.dow]}.`,
			confidence: storm.confidence,
			kind: 'clima',
			ctaLabel: 'Revisar stock',
			ctaHref: '/inventario/reposicion'
		});
	}
	return alerts.slice(0, 3);
}

export function buildCommercialInsights(input: InsightsInput): CommercialInsights {
	const { segment, todayIso, weather } = input;
	const orders = segment === 'minorista' ? input.orders.filter((o) => o.isDefaultTier) : input.orders;
	const clean = cleanTrainingDays(orders, todayIso);
	const cleanDates = new Set(clean.map((d) => d.date));
	const cleanOrders = orders.filter((o) => cleanDates.has(o.date));
	const hourly = weather.data?.hourlyByKey ?? {};

	const test = backtest(clean, hourly);
	const model = fit(clean, hourly);
	const shift = drinkShift(cleanOrders, hourly);
	const januaryDays = clean.filter((d) => d.date.slice(5, 7) === '01').length;

	const week: DayProjection[] = Array.from({ length: 7 }, (_, dayIndex) => {
		const date = addDays(todayIso, dayIndex + 1);
		const dow = dowOf(date);
		const w = weather.data?.dailyByDate[date];
		const specialLabel = getSpecialDateLabel(date);
		const dayWeather = model.dayWeather(date);
		const normal = clean.length ? model.orders(dow) : null;
		const projected = normal !== null && !specialLabel;
		const factor = test.active && dayWeather ? dayWeather.factor : 1;
		const band = (mid: number): Band => ({
			low: Math.max(0, Math.floor(mid * (1 + test.lowRel))),
			mid: Math.round(mid),
			high: Math.ceil(mid * (1 + test.highRel))
		});
		const weatherDeltaPct = projected && test.active && dayWeather ? round1((factor - 1) * 100) : null;

		const reasons: string[] = [];
		if (specialLabel) reasons.push('Fecha especial: el patrón normal no aplica');
		else if (normal === null) reasons.push('Todavía no hay días de venta comparables.');
		else {
			reasons.push(`Un ${DOW_NAMES[dow]} normal ronda ${Math.round(normal)} tickets.`);
			if (weatherDeltaPct !== null) reasons.push(`Ajuste por clima: ${weatherDeltaPct > 0 ? '+' : ''}${weatherDeltaPct}%.`);
			else reasons.push(w ? 'Sin ajuste por clima.' : 'Sin pronóstico del clima para este día.');
		}

		const signals = specialLabel
			? []
			: shift.filter((s) => (s.condition === 'lluvia' ? (w?.rainMm ?? 0) >= 1 : (w?.tmax ?? 0) >= 25));

		return {
			date,
			dow,
			tmax: w?.tmax ?? null,
			tmin: w?.tmin ?? null,
			rainMm: w?.rainMm ?? null,
			rainProbMax: w?.rainProbMax ?? null,
			windMax: w?.windMax ?? null,
			wmo: w?.wmo ?? null,
			specialLabel,
			normalDowOrders: normal === null ? null : Math.round(normal),
			projectedOrders: projected ? band(normal * factor) : null,
			projectedRevenue: projected ? band(model.revenue(dow) * factor) : null,
			weatherDeltaPct,
			confidence: confidenceFor({
				cleanDays: clean.length,
				dowDays: model.dowDays(dow),
				unseenCell: dayWeather?.unseen ?? false,
				targetDate: date,
				januaryDays,
				dayIndex,
				weatherActive: test.active && dayWeather !== null
			}),
			reasons,
			categorySignals: signals.map((s) => ({ category: s.category, deltaPct: s.deltaPct, days: s.days }))
		};
	});

	const dates = [...new Set(orders.map((o) => o.date))].sort();
	const avg = (total: number) => (clean.length ? round1(total / clean.length) : 0);

	return {
		generatedAt: input.generatedAt,
		segment,
		historyRange: { from: dates[0] ?? null, to: dates.at(-1) ?? null, totalDays: dates.length, cleanDays: clean.length },
		weather: { status: weather.status, fetchedAt: weather.fetchedAt, attribution: ATTRIBUTION },
		weatherModel: {
			active: test.active,
			reason: test.reason,
			backtestDays: test.backtestDays,
			dowOnlyMae: test.dowOnlyMae,
			weatherMae: test.weatherMae
		},
		alerts: buildAlerts(week, shift),
		week,
		combos: mineCombos(input.baskets, input.products, input.comboOffers),
		patterns: {
			dow: Array.from({ length: 7 }, (_, dow) => {
				const ds = clean.filter((d) => dowOf(d.date) === dow);
				return { dow, medianOrders: median(ds.map((d) => d.orders)), medianRevenue: median(ds.map((d) => d.revenue)), days: ds.length };
			}),
			hours: OPEN_HOURS.map((hour) => ({
				hour,
				avgOrders: avg(sum(clean.map((d) => d.hourly[hour]))),
				avgRevenue: avg(sum(cleanOrders.filter((o) => o.hour === hour).map((o) => o.total)))
			})),
			vampire: timeLifts(cleanOrders, (o) => o.hour >= 19),
			early: timeLifts(cleanOrders, (o) => o.hour < 15)
		},
		weatherInsights: { ...buildMatrix(clean, hourly), drinkShift: shift }
	};
}
