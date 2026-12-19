/**
 * OpenObserve sender (stream `erp`). Silent no-op unless OPENOBSERVE_URL, _USER and _PASSWORD
 * are set. Events go through the allowlist sanitizer, wait in a bounded in-memory queue and
 * ship in small batches; reporting never throws and never blocks a request.
 * ponytail: in-memory queue, events still queued when the process dies are lost.
 */
import { env } from './env';
import { sanitizeObservabilityEvent, type ObservabilityEvent } from '$lib/observability-sanitize';

const MAX_QUEUE = 200;
const BATCH_SIZE = 20;
const FLUSH_INTERVAL_MS = 1000;
const TIMEOUT_MS = 2000;

const queue: ObservabilityEvent[] = [];
let dropped = 0;
let flushing = false;
let timer: ReturnType<typeof setInterval> | null = null;

function config() {
	const { OPENOBSERVE_URL: url, OPENOBSERVE_USER: user, OPENOBSERVE_PASSWORD: password } = env;
	if (!url || !user || !password) return null;
	return {
		endpoint: `${url.replace(/\/+$/, '')}/api/${encodeURIComponent(env.OPENOBSERVE_ORG)}/${encodeURIComponent(env.OPENOBSERVE_STREAM)}/_json`,
		authorization: `Basic ${Buffer.from(`${user}:${password}`).toString('base64')}`
	};
}

export function reportEvent(partial: ObservabilityEvent): void {
	try {
		if (!config()) return;
		queue.push(
			sanitizeObservabilityEvent({
				timestamp: new Date().toISOString(),
				product: 'erp',
				service: 'erp-frontend',
				env: env.NODE_ENV,
				release: env.APP_RELEASE,
				level: 'info',
				source: 'server',
				...partial
			})
		);
		if (queue.length > MAX_QUEUE) {
			queue.shift();
			dropped++;
		}
		if (!timer) {
			timer = setInterval(() => void flushObservability(), FLUSH_INTERVAL_MS);
			// Never keep a CLI or test process alive just to ship events.
			(timer as { unref?: () => void }).unref?.();
		}
	} catch {
		// Observability must never break the request that reports.
	}
}

/** POST one batch; a single retry on 429/5xx. False when the batch could not be delivered. */
async function send(cfg: NonNullable<ReturnType<typeof config>>, batch: ObservabilityEvent[]): Promise<boolean> {
	for (let attempt = 0; attempt < 2; attempt++) {
		try {
			const res = await fetch(cfg.endpoint, {
				method: 'POST',
				headers: { authorization: cfg.authorization, 'content-type': 'application/json' },
				body: JSON.stringify(batch),
				signal: AbortSignal.timeout(TIMEOUT_MS)
			});
			if (res.ok) return true;
			if (res.status !== 429 && res.status < 500) return false;
		} catch {
			return false;
		}
	}
	return false;
}

export async function flushObservability(): Promise<void> {
	const cfg = config();
	if (!cfg || flushing) return;
	flushing = true;
	try {
		if (dropped > 0) {
			console.warn(`OpenObserve queue full: dropped ${dropped} oldest events.`);
			dropped = 0;
		}
		while (queue.length > 0) {
			const batch = queue.splice(0, BATCH_SIZE);
			// A failed batch is dropped, not re-queued: the queue stays bounded while OpenObserve is down.
			if (!(await send(cfg, batch))) console.warn(`OpenObserve: could not deliver ${batch.length} events.`);
		}
	} catch {
		// Never surface sender failures.
	} finally {
		flushing = false;
	}
}
