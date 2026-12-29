import { isHttpError, isRedirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';
import { extractSafeErrorCode } from '$lib/observability-sanitize';
import { InvalidCredentialsError } from './auth';
import { BusinessError } from './catalog';
import { reportEvent } from './observability';

/**
 * Call it in every catch that answers the user instead of rethrowing: such errors never reach
 * `handleError`, so nobody would know. Expected rejections (business rules, wrong password, redirects) are
 * ignored. Never throws.
 */
export function reportHandledError(err: unknown): void {
	if (err instanceof BusinessError || err instanceof InvalidCredentialsError) return;
	if (isRedirect(err) || isHttpError(err)) return;
	let event: ReturnType<typeof getRequestEvent> | undefined;
	try {
		event = getRequestEvent();
	} catch {
		// Outside a request (or after a stream started): report without its context.
	}
	const errorCode = extractSafeErrorCode(err);
	const routePattern = event ? (event.route.id ?? 'unmatched') : undefined;
	// Code and route only: a raw database error carries SQL and its parameters (customer data).
	console.error(`Handled error ${errorCode} at ${routePattern ?? 'unknown route'} (${event?.locals.requestId ?? 'no request'})`);
	reportEvent({
		level: 'error',
		source: 'server',
		event: 'handled_error',
		requestId: event?.locals.requestId,
		host: event?.url.hostname,
		routePattern,
		method: event?.request.method,
		errorCode
	});
}

/** What the user may read: our own messages, never the text of an unexpected error (it can carry SQL and data). */
export function userMessage(err: unknown, fallback: string): string {
	return err instanceof BusinessError || err instanceof InvalidCredentialsError ? err.message : fallback;
}
