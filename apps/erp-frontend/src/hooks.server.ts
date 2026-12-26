import type { Handle, HandleServerError } from '@sveltejs/kit';
import { redirect, error, json } from '@sveltejs/kit';
import { verifyToken, signToken } from '$lib/server/auth';
import { ADMIN_ROLES, CAJA_ROLES } from '$lib/labels';
import { reportEvent } from '$lib/server/observability';
import { extractSafeErrorCode } from '$lib/observability-sanitize';

const ADMIN_HOST = 'admin.sededebebidas.com.ar';
const CAJA_HOST = 'caja.sededebebidas.com.ar';

const SLOW_REQUEST_MS = 2000;

/** Tags every request with a requestId and reports 5xx, 409 and slow responses (route pattern only, never the raw URL). */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.requestId = crypto.randomUUID();
	const started = performance.now();
	const response = await route({ event, resolve });
	const durationMs = Math.round(performance.now() - started);
	const status = response.status;
	const slow = durationMs >= SLOW_REQUEST_MS;
	if (status >= 500 || status === 409 || slow) {
		reportEvent({
			level: status >= 500 ? 'error' : 'warn',
			source: 'server',
			event: status >= 500 ? 'http_server_error' : status === 409 ? 'http_conflict' : 'http_slow',
			requestId: event.locals.requestId,
			host: event.url.hostname,
			routePattern: event.route.id ?? 'unmatched',
			method: event.request.method,
			status,
			durationMs
		});
	}
	return response;
};

export const handleError: HandleServerError = ({ error, event, status, message }) => {
	if (status === 404) return { message };
	console.error(error);
	reportEvent({
		level: 'error',
		source: 'server',
		event: 'unhandled_error',
		requestId: event.locals.requestId,
		host: event.url.hostname,
		routePattern: event.route.id ?? 'unmatched',
		method: event.request.method,
		status,
		errorCode: extractSafeErrorCode(error)
	});
	const isCajaApi = event.url.pathname.startsWith('/caja/api/');
	return {
		message: status >= 500
			? isCajaApi
				? 'No se pudo confirmar la operación. Revisá los tickets/ventas antes de reintentar.'
				: 'Ocurrió un error interno. Reintentá o avisá a soporte.'
			: message,
		requestId: event.locals.requestId
	};
};

const route: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get('jwt');
	event.locals.user = token ? await verifyToken(token) : null;
	if (token && !event.locals.user) event.cookies.delete('jwt', { path: '/' });

	const host = event.request.headers.get('x-forwarded-host') ?? event.url.hostname;
	// Decoded like the router does: `/caja/%64istribuidora` is the same page, so it gets the same checks.
	const pathname = event.url.pathname.split('%25').map(decodeURI).join('%25');
	const isCajaApi = pathname.startsWith('/caja/api/');
	const isCajaPath = pathname === '/caja' || pathname.startsWith('/caja/');

	// One deploy, two subdomains: caja.* only ever serves /caja/*; admin.* serves
	// everything else. Unknown hosts (local dev, preview) fall through unrestricted.
	if (host === CAJA_HOST) {
		if (pathname === '/') redirect(303, '/caja');
		if (!isCajaPath) error(404, 'Not found');
	} else if (host === ADMIN_HOST) {
		if (isCajaPath) {
			// The backoffice links to the register, which lives on its own subdomain.
			if (event.request.method === 'GET' && !isCajaApi) redirect(303, `https://${CAJA_HOST}${pathname}`);
			error(404, 'Not found');
		}
	}

	// Una respuesta directa del hook no pasa por resolve: enviamos la baja de
	// cookie explícitamente, además de bloquear el acceso con JSON.
	// Some screens read `error` and others `message`.
	const authError = (status: number, message: string) => json({ message, error: message }, {
		status,
		headers: { 'set-cookie': event.cookies.serialize('jwt', '', { path: '/', maxAge: 0 }) }
	});

	if (isCajaPath) {
		const isPublic = pathname === '/caja/login' || pathname === '/caja/logout';
		if (!event.locals.user && !isPublic) {
			if (isCajaApi) return authError(401, 'Tu sesión venció. Iniciá sesión en otra pestaña y volvé a confirmar la venta.');
			redirect(303, '/caja/login');
		}

		if (event.locals.user && !isPublic) {
			if (!CAJA_ROLES.includes(event.locals.user.role)) {
				event.cookies.delete('jwt', { path: '/' });
				if (isCajaApi) return authError(403, 'Tu usuario no tiene acceso a la caja.');
				redirect(303, '/caja/login');
			}

			const isDistribuidora = pathname.startsWith('/caja/distribuidora');
			const role = event.locals.user.role;

			if (role === 'CAJERO_LOCAL' && isDistribuidora) {
				redirect(303, '/caja');
			}
			if (role === 'CAJERO_DISTRIBUIDORA' && !isDistribuidora && !isCajaApi && pathname !== '/caja/presupuestos') {
				redirect(303, '/caja/distribuidora');
			}
		}

		if (event.locals.user) {
			// Caja sigue abierta mientras se use: cada request re-firma un JWT de 30 días
			// (con la tokenVersion vigente), así un token abandonado o robado vence solo.
			event.cookies.set('jwt', signToken(event.locals.user, true), {
				path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 400
			});
		}
		return resolve(event);
	}

	const publicRoutes = ['/login', '/logout', '/mayorista', '/api/public'];
	const isPublic = publicRoutes.some((route) => pathname.startsWith(route));
	// Never redirect an API call: fetch follows it and takes the login page for a successful answer.
	const isApi = pathname.startsWith('/api/');

	if (!event.locals.user && !isPublic) {
		if (isApi) return authError(401, 'Tu sesión venció. Iniciá sesión en otra pestaña y volvé a intentar.');
		redirect(303, '/login');
	}

	// Los cajeros no pueden ver el backoffice — redirigir al login con mensaje
	if (event.locals.user && !isPublic && !ADMIN_ROLES.includes(event.locals.user.role)) {
		if (isApi) return authError(403, 'Esta acción es solo para administradores.');
		event.cookies.delete('jwt', { path: '/' });
		redirect(303, '/login?error=no_access');
	}

	return resolve(event);
};
