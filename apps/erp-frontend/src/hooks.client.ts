import type { HandleClientError } from '@sveltejs/kit';
import { extractSafeErrorCode } from '$lib/observability-sanitize';

/** Reports unexpected browser errors (no credentials, no message text) and never throws. */
export const handleError: HandleClientError = ({ error, status, message }) => {
	try {
		if (status !== 404) {
			const body = JSON.stringify({
				routePattern: location.pathname.slice(0, 120),
				status,
				errorCode: extractSafeErrorCode(error)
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
