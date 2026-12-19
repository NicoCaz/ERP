import type { HandleClientError } from '@sveltejs/kit';
import { ALLOWED_CLIENT_ERROR_CODES } from '$lib/observability-sanitize';

/** Maps a browser error to the closed client code list: never free text from the error. */
function clientErrorCode(error: unknown, status: number): string {
	const name = error instanceof Error ? error.name : undefined;
	const message = error instanceof Error ? error.message : '';
	if (/dynamically imported module|Importing a module script failed/i.test(message)) return 'CHUNK_LOAD_ERROR';
	if (name && ALLOWED_CLIENT_ERROR_CODES.has(name)) return name;
	return status >= 500 ? 'CLIENT_HTTP_5XX' : status >= 400 ? 'CLIENT_HTTP_4XX' : 'CLIENT_UNHANDLED_ERROR';
}

/** Reports unexpected browser errors (route id only, no URL, no message text) and never throws. */
export const handleError: HandleClientError = ({ error, event, status, message }) => {
	try {
		if (status !== 404) {
			const body = JSON.stringify({
				routePattern: event.route?.id ?? 'unmatched',
				status,
				errorCode: clientErrorCode(error, status)
			});
			fetch(location.pathname.startsWith('/caja') ? '/caja/api/client-errors' : '/api/client-errors', {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body,
				keepalive: true
			}).catch(() => {});
		}
	} catch {
		// Reporting must never break error rendering.
	}
	return { message };
};
