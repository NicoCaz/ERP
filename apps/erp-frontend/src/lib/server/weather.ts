// Open-Meteo (free tier) client for Mar del Plata. No $lib imports: node --test runs this file directly.
import { z } from 'zod';

export type HourlyWeatherPoint = {
	hourKey: string; // 'YYYY-MM-DDTHH:00' ART
	date: string; // 'YYYY-MM-DD'
	hour: number; // 0..23
	temp: number;
	precip: number;
	rain3h: number; // rolling sum of precip at [t-2, t-1, t]
	wind: number;
	wmo: number;
};
export type DailyWeatherPoint = {
	date: string;
	tmax: number;
	tmin: number;
	rainMm: number;
	rainProbMax: number | null;
	windMax: number;
	wmo: number;
};
export type WeatherData = {
	hourlyByKey: Record<string, HourlyWeatherPoint>;
	dailyByDate: Record<string, DailyWeatherPoint>;
	dailyList: DailyWeatherPoint[];
};
export type WeatherResult = {
	status: 'ok' | 'stale' | 'unavailable';
	fetchedAt: string | null;
	data: WeatherData | null;
};

export const WEATHER_URL =
	'https://api.open-meteo.com/v1/forecast?latitude=-38.0055&longitude=-57.5426&past_days=92&forecast_days=8' +
	'&hourly=temperature_2m,precipitation,wind_speed_10m,weather_code' +
	'&daily=temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max,weather_code' +
	'&timezone=America%2FArgentina%2FBuenos_Aires';

const FRESH_MS = 3 * 60 * 60 * 1000;
const STALE_MS = 24 * 60 * 60 * 1000;
const BACKOFF_MS = 5 * 60 * 1000;
const TIMEOUT_MS = 4000;

const nums = z.array(z.number().nullable());
const times = z.array(z.string()).min(1);
const responseSchema = z.object({
	hourly: z.object({
		time: times,
		temperature_2m: nums,
		precipitation: nums,
		wind_speed_10m: nums,
		weather_code: nums
	}),
	daily: z.object({
		time: times,
		temperature_2m_max: nums,
		temperature_2m_min: nums,
		precipitation_sum: nums,
		precipitation_probability_max: nums,
		wind_speed_10m_max: nums,
		weather_code: nums
	})
});

export function parseWeather(json: unknown): WeatherData {
	const { hourly: h, daily: d } = responseSchema.parse(json);
	const hourlyByKey: Record<string, HourlyWeatherPoint> = {};
	h.time.forEach((hourKey, i) => {
		const temp = h.temperature_2m[i];
		const wind = h.wind_speed_10m[i];
		if (temp == null || wind == null) return; // hole in the upstream series
		const rain3h = [i - 2, i - 1, i].reduce((sum, j) => sum + (h.precipitation[j] ?? 0), 0);
		hourlyByKey[hourKey] = {
			hourKey,
			date: hourKey.slice(0, 10),
			hour: Number(hourKey.slice(11, 13)),
			temp,
			precip: h.precipitation[i] ?? 0,
			rain3h: Math.round(rain3h * 100) / 100,
			wind,
			wmo: h.weather_code[i] ?? 0
		};
	});

	const dailyList: DailyWeatherPoint[] = [];
	d.time.forEach((date, i) => {
		const tmax = d.temperature_2m_max[i];
		const tmin = d.temperature_2m_min[i];
		if (tmax == null || tmin == null) return;
		dailyList.push({
			date,
			tmax,
			tmin,
			rainMm: d.precipitation_sum[i] ?? 0,
			rainProbMax: d.precipitation_probability_max[i] ?? null,
			windMax: d.wind_speed_10m_max[i] ?? 0,
			wmo: d.weather_code[i] ?? 0
		});
	});

	return { hourlyByKey, dailyByDate: Object.fromEntries(dailyList.map((p) => [p.date, p])), dailyList };
}

export async function fetchWeather(fetchFn: typeof fetch = fetch): Promise<WeatherData> {
	const res = await fetchFn(WEATHER_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) throw new Error(`Open-Meteo HTTP ${res.status}`);
	return parseWeather(await res.json());
}

export function createWeatherClient(fetchFn: typeof fetch = fetch, nowFn: () => number = Date.now) {
	let cached: { data: WeatherData; at: number } | null = null;
	let failedAt: number | null = null;
	let inflight: Promise<WeatherResult> | null = null;

	const fromCache = (): WeatherResult => {
		const age = cached ? nowFn() - cached.at : Infinity;
		if (!cached || age > STALE_MS) return { status: 'unavailable', fetchedAt: null, data: null };
		return {
			status: age < FRESH_MS ? 'ok' : 'stale',
			fetchedAt: new Date(cached.at).toISOString(),
			data: cached.data
		};
	};

	async function refresh(): Promise<WeatherResult> {
		try {
			cached = { data: await fetchWeather(fetchFn), at: nowFn() };
			failedAt = null;
		} catch (error) {
			failedAt = nowFn();
			console.warn('[weather] Open-Meteo unavailable:', error instanceof Error ? error.message : error);
		}
		return fromCache();
	}

	return {
		get(): Promise<WeatherResult> {
			const current = fromCache();
			const backingOff = failedAt !== null && nowFn() - failedAt < BACKOFF_MS;
			if (current.status === 'ok' || backingOff) return Promise.resolve(current);
			inflight ??= refresh().finally(() => (inflight = null));
			return inflight;
		},
		reset() {
			cached = null;
			failedAt = null;
			inflight = null;
		}
	};
}

const client = createWeatherClient();
export const getWeather = (): Promise<WeatherResult> => client.get();
export const resetWeatherCacheForTests = (): void => client.reset();
