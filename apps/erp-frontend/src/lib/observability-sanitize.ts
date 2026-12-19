/**
 * Observability event allowlist. Pure, no $env/$app imports: runs under `node --test`.
 * Only the fields below ever reach OpenObserve, so cookies, tokens, SQL, request bodies,
 * PII or receipt images cannot leak through an event.
 */

export type ObservabilityLevel = 'info' | 'warn' | 'error';
export type ObservabilitySource = 'server' | 'client' | 'arca' | 'db';

export type ObservabilityEvent = {
	timestamp?: string;
	product?: string;
	service?: string;
	env?: string;
	release?: string;
	level?: ObservabilityLevel;
	source?: ObservabilitySource;
	event?: string;
	requestId?: string;
	host?: string;
	routePattern?: string;
	method?: string;
	status?: number;
	durationMs?: number;
	errorCode?: string;
};

const MAX_STRING = 120;
const STRING_KEYS = ['timestamp', 'product', 'service', 'env', 'release', 'event', 'requestId', 'host', 'method', 'errorCode'] as const;
const LEVELS: readonly string[] = ['info', 'warn', 'error'];
const SOURCES: readonly string[] = ['server', 'client', 'arca', 'db'];
// Covers app codes (CASH_SESSION_CHANGED), Postgres SQLSTATEs (23505) and Node codes (ECONNREFUSED).
const SAFE_CODE = /^[A-Za-z0-9_]{1,40}$/;

const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_STRING) : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);

/** Copies only the allowlisted fields, with strings capped and query strings stripped from routePattern. */
export function sanitizeObservabilityEvent(raw: unknown): ObservabilityEvent {
	const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const key of STRING_KEYS) {
		const v = str(src[key]);
		if (v !== undefined) out[key] = v;
	}
	if (typeof src.routePattern === 'string') out.routePattern = src.routePattern.split(/[?#]/)[0].slice(0, MAX_STRING);
	if (typeof src.level === 'string' && LEVELS.includes(src.level)) out.level = src.level;
	if (typeof src.source === 'string' && SOURCES.includes(src.source)) out.source = src.source;
	const status = num(src.status);
	if (status !== undefined) out.status = status;
	const durationMs = num(src.durationMs);
	if (durationMs !== undefined) out.durationMs = durationMs;
	return out as ObservabilityEvent;
}

/** A short, non-sensitive code for an error: app code, Postgres SQLSTATE or error name. */
export function extractSafeErrorCode(err: unknown): string {
	if (!err || typeof err !== 'object') return 'UNKNOWN_ERROR';
	const e = err as { code?: unknown; name?: unknown; cause?: { code?: unknown } };
	for (const code of [e.code, e.cause?.code]) {
		if (typeof code === 'string' && SAFE_CODE.test(code)) return code;
	}
	return typeof e.name === 'string' && SAFE_CODE.test(e.name) ? e.name : 'UNKNOWN_ERROR';
}
