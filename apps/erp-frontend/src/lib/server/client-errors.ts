import { z } from 'zod';
import { reportEvent } from './observability';
import { sanitizeClientErrorCode, sanitizeClientRoutePattern } from '$lib/observability-sanitize';

const MAX_BODY_BYTES = 2048;
const RATE_LIMIT = 20;
const RATE_WINDOW_MS = 60_000;

const clientErrorSchema = z
	.object({
		routePattern: z.string().max(120),
		status: z.number().int().min(100).max(599).optional(),
		// Mapped to the closed client list below; the regex only rejects free text early.
		errorCode: z.string().max(64).regex(/^[A-Za-z0-9_]+$/).optional()
	})
	.strict();

// ponytail: per-process sliding window keyed by user id; fine for a few terminals, move to a shared store if it scales out.
const hits = new Map<string, number[]>();

function rateLimited(key: string): boolean {
	const now = Date.now();
	const recent = (hits.get(key) ?? []).filter((t) => now - t < RATE_WINDOW_MS);
	const limited = recent.length >= RATE_LIMIT;
	if (!limited) recent.push(now);
	hits.set(key, recent);
	return limited;
}

/** Reads at most `max` bytes of the body; null when it is larger. */
async function readCapped(request: Request, max: number): Promise<string | null> {
	const reader = request.body?.getReader();
	if (!reader) return '';
	const chunks: Uint8Array[] = [];
	let size = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		size += value.byteLength;
		if (size > max) {
			await reader.cancel().catch(() => {});
			return null;
		}
		chunks.push(value);
	}
	return Buffer.concat(chunks).toString('utf8');
}

/**
 * Browser error report: same-origin only, tiny body, strict schema, rate limited per user.
 * The caller has already authenticated `userId`. Forwards a sanitized `source: 'client'` event.
 */
export async function handleClientErrorReport(request: Request, url: URL, userId: string, requestId?: string): Promise<Response> {
	const origin = request.headers.get('origin');
	if (origin && origin !== url.origin) return new Response(null, { status: 403 });

	if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) return new Response(null, { status: 413 });
	const text = await readCapped(request, MAX_BODY_BYTES).catch(() => null);
	if (text === null) return new Response(null, { status: 413 });

	let body: unknown;
	try {
		body = JSON.parse(text);
	} catch {
		return new Response(null, { status: 400 });
	}
	const parsed = clientErrorSchema.safeParse(body);
	if (!parsed.success) return new Response(null, { status: 400 });

	if (rateLimited(userId)) return new Response(null, { status: 429 });

	reportEvent({
		level: 'error',
		source: 'client',
		event: 'client_error',
		requestId,
		host: url.hostname,
		routePattern: sanitizeClientRoutePattern(parsed.data.routePattern),
		status: parsed.data.status,
		errorCode: parsed.data.errorCode === undefined ? undefined : sanitizeClientErrorCode(parsed.data.errorCode)
	});
	return new Response(null, { status: 204 });
}
