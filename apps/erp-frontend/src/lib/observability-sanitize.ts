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

/**
 * Every SvelteKit route id under src/routes (pages and endpoints), plus 'unmatched'.
 * Only these may travel as routePattern, so a raw path with an email, CUIT or id can never leak.
 * A test walks src/routes and fails when a new route is missing here.
 */
export const ALLOWED_ROUTE_PATTERNS: ReadonlySet<string> = new Set([
	'unmatched',
	'/(app)',
	'/(app)/asistente',
	'/(app)/catalogo/categorias',
	'/(app)/catalogo/ofertas',
	'/(app)/catalogo/ofertas/[id]',
	'/(app)/catalogo/ofertas/nueva',
	'/(app)/catalogo/productos',
	'/(app)/catalogo/productos/[id]',
	'/(app)/catalogo/productos/nuevo',
	'/(app)/catalogo/productos/sku-lookup',
	'/(app)/clientes',
	'/(app)/clientes/[id]',
	'/(app)/clientes/nuevo',
	'/(app)/configuracion',
	'/(app)/deudores',
	'/(app)/gastos',
	'/(app)/gastos/empleados',
	'/(app)/inventario',
	'/(app)/inventario/ajuste',
	'/(app)/inventario/compras',
	'/(app)/inventario/conteo',
	'/(app)/inventario/compras/nuevo',
	'/(app)/inventario/movimientos',
	'/(app)/inventario/reposicion',
	'/(app)/inventario/valorizado',
	'/(app)/logistica',
	'/(app)/logistica/hojas/[id]',
	'/(app)/reportes',
	'/(app)/reportes/inteligencia',
	'/(app)/usuarios',
	'/(app)/ventas/pedidos',
	'/(app)/ventas/pedidos/[id]',
	'/(app)/ventas/pedidos/nuevo',
	'/(app)/ventas/resumen',
	'/api/catalog/products/quick-create',
	'/api/chat',
	'/api/client-errors',
	'/api/deudores',
	'/api/inventory/receipts/[id]',
	'/api/inventory/scan-receipt',
	'/api/public/catalogo',
	'/api/voice/speak',
	'/caja/(local)',
	'/caja/(local)/resumen',
	'/caja/api/cash-sessions/close',
	'/caja/api/cash-sessions/movements',
	'/caja/api/cash-sessions/movements/[id]/cancel',
	'/caja/api/cash-sessions/summary',
	'/caja/api/client-errors',
	'/caja/api/orders',
	'/caja/api/orders/products/search',
	'/caja/api/pos/day-report',
	'/caja/api/pos/products',
	'/caja/api/pos/sales',
	'/caja/api/price-signs',
	'/caja/distribuidora',
	'/caja/distribuidora/resumen',
	'/caja/login',
	'/caja/presupuestos',
	'/caja/logout',
	'/login',
	'/logout',
	'/mayorista',
	'/caja/api/deudores',
	'/caja/api/pos/debts',
]);

/** The only error codes a browser may report (its input is untrusted). */
export const ALLOWED_CLIENT_ERROR_CODES: ReadonlySet<string> = new Set([
	'CLIENT_ERROR',
	'CLIENT_UNHANDLED_ERROR',
	'NETWORK_ERROR',
	'CHUNK_LOAD_ERROR',
	'TypeError',
	'RangeError',
	'SyntaxError',
	'ReferenceError',
	'AbortError',
	'CLIENT_HTTP_4XX',
	'CLIENT_HTTP_5XX',
	'UNKNOWN_ERROR',
]);

export function sanitizeClientRoutePattern(raw: unknown): string {
	return typeof raw === 'string' && ALLOWED_ROUTE_PATTERNS.has(raw) ? raw : 'unmatched';
}

export function sanitizeClientErrorCode(raw: unknown): string {
	return typeof raw === 'string' && ALLOWED_CLIENT_ERROR_CODES.has(raw) ? raw : 'CLIENT_ERROR';
}

const str = (v: unknown) => (typeof v === 'string' ? v.slice(0, MAX_STRING) : undefined);
const num = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);

/**
 * Copies only the allowlisted fields, with strings capped. routePattern loses its query string and
 * must be a known route id (else 'unmatched'); client error codes must be in the client list.
 */
export function sanitizeObservabilityEvent(raw: unknown): ObservabilityEvent {
	const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
	const out: Record<string, unknown> = {};
	for (const key of STRING_KEYS) {
		const v = str(src[key]);
		if (v !== undefined) out[key] = v;
	}
	if (typeof src.routePattern === 'string') out.routePattern = sanitizeClientRoutePattern(src.routePattern.split(/[?#]/)[0]);
	if (typeof src.level === 'string' && LEVELS.includes(src.level)) out.level = src.level;
	if (typeof src.source === 'string' && SOURCES.includes(src.source)) out.source = src.source;
	// Browser input is untrusted: its error code must come from the closed client list.
	if (out.source === 'client' && out.errorCode !== undefined) out.errorCode = sanitizeClientErrorCode(out.errorCode);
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
