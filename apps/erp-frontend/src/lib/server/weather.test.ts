// Run with: node --test src/lib/server/weather.test.ts
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createWeatherClient, parseWeather, WEATHER_URL } from './weather.ts';

const payload = () => ({
	hourly: {
		time: ['2026-12-10T09:00', '2026-12-10T10:00', '2026-12-10T11:00', '2026-12-10T12:00', '2026-12-10T13:00'],
		temperature_2m: [20, 21, 22, 23, null],
		precipitation: [1, null, 0.5, 0, 0],
		wind_speed_10m: [10, 11, 12, 13, 14],
		weather_code: [0, 1, 2, null, 3]
	},
	daily: {
		time: ['2026-12-10', '2026-12-11'],
		temperature_2m_max: [25, null],
		temperature_2m_min: [15, 14],
		precipitation_sum: [1.5, 0],
		precipitation_probability_max: [null, 10],
		wind_speed_10m_max: [20, 21],
		weather_code: [3, 1]
	}
});

function harness() {
	const state = { now: Date.parse('2026-12-10T12:00:00Z'), fail: false, calls: 0 };
	const fetchFn = (async (url: string, init?: RequestInit) => {
		state.calls++;
		assert.equal(url, WEATHER_URL);
		assert.ok(init?.signal instanceof AbortSignal);
		if (state.fail) throw new DOMException('The operation timed out', 'TimeoutError');
		return new Response(JSON.stringify(payload()));
	}) as typeof fetch;
	return { state, client: createWeatherClient(fetchFn, () => state.now) };
}
const HOUR = 3_600_000;
const MIN = 60_000;

describe('weather', () => {
	it('parses, rolls rain over 3 hours and skips null holes', () => {
		const data = parseWeather(payload());
		assert.equal(data.hourlyByKey['2026-12-10T11:00'].rain3h, 1.5);
		assert.equal(data.hourlyByKey['2026-12-10T12:00'].rain3h, 0.5);
		assert.equal(data.hourlyByKey['2026-12-10T12:00'].wmo, 0);
		assert.equal(data.hourlyByKey['2026-12-10T13:00'], undefined);
		assert.equal(data.dailyList.length, 1);
		assert.equal(data.dailyByDate['2026-12-10'].rainProbMax, null);
	});

	it('rejects an invalid shape', async () => {
		assert.throws(() => parseWeather({ hourly: {} }));
		const bad = (async () => new Response('{"error":true}')) as typeof fetch;
		assert.deepEqual(await createWeatherClient(bad).get(), { status: 'unavailable', fetchedAt: null, data: null });
	});

	it('shares one in-flight request and stays fresh for 3h', async () => {
		const { state, client } = harness();
		const [a, b] = await Promise.all([client.get(), client.get()]);
		assert.equal(state.calls, 1);
		assert.equal(a.status, 'ok');
		assert.equal(b.data, a.data);
		state.now += 3 * HOUR - 1;
		await client.get();
		assert.equal(state.calls, 1);
		state.now += 2;
		await client.get();
		assert.equal(state.calls, 2);
	});

	it('serves stale up to 24h after a timeout, backs off 5 minutes, then gives up', async () => {
		const { state, client } = harness();
		const first = await client.get();
		state.fail = true;
		state.now += 4 * HOUR;
		const stale = await client.get();
		assert.equal(stale.status, 'stale');
		assert.equal(stale.fetchedAt, first.fetchedAt);
		assert.equal(state.calls, 2);
		state.now += 4 * MIN;
		assert.equal((await client.get()).status, 'stale');
		assert.equal(state.calls, 2);
		state.now += 2 * MIN;
		await client.get();
		assert.equal(state.calls, 3);
		state.now += 21 * HOUR;
		assert.deepEqual(await client.get(), { status: 'unavailable', fetchedAt: null, data: null });
	});

	it('never throws with no cache and recovers after the backoff', async () => {
		const { state, client } = harness();
		state.fail = true;
		assert.equal((await client.get()).status, 'unavailable');
		await client.get();
		assert.equal(state.calls, 1);
		state.fail = false;
		state.now += 5 * MIN;
		assert.equal((await client.get()).status, 'ok');
	});
});
