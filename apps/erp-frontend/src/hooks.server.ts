import type { Handle } from '@sveltejs/kit';
import { redirect, error } from '@sveltejs/kit';
import { verifyToken } from '$lib/server/auth';

const ADMIN_ROLES = ['PROPIETARIO', 'ADMIN'];
const CAJA_ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA'];

const ADMIN_HOST = 'admin.sededebebidas.com.ar';
const CAJA_HOST = 'caja.sededebebidas.com.ar';

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get('jwt');
	event.locals.user = null;

	if (token) {
		const user = verifyToken(token);
		if (user) {
			event.locals.user = user;
		} else {
			event.cookies.delete('jwt', { path: '/' });
		}
	}

	const host = event.request.headers.get('x-forwarded-host') ?? event.url.hostname;
	const pathname = event.url.pathname;
	const isCajaPath = pathname === '/caja' || pathname.startsWith('/caja/');

	// One deploy, two subdomains: caja.* only ever serves /caja/*; admin.* serves
	// everything else. Unknown hosts (local dev, preview) fall through unrestricted.
	if (host === CAJA_HOST) {
		if (pathname === '/') redirect(303, '/caja');
		if (!isCajaPath) error(404, 'Not found');
	} else if (host === ADMIN_HOST) {
		if (isCajaPath) error(404, 'Not found');
	}

	if (isCajaPath) {
		const isPublic = pathname === '/caja/login' || pathname === '/caja/logout';

		if (!event.locals.user && !isPublic) {
			redirect(303, '/caja/login');
		}

		if (event.locals.user && !isPublic) {
			if (!CAJA_ROLES.includes(event.locals.user.role)) {
				event.cookies.delete('jwt', { path: '/' });
				redirect(303, '/caja/login');
			}

			const isDistribuidora = pathname.startsWith('/caja/distribuidora');
			const role = event.locals.user.role;

			if (role === 'CAJERO_LOCAL' && isDistribuidora) {
				redirect(303, '/caja');
			}
			if (role === 'CAJERO_DISTRIBUIDORA' && !isDistribuidora) {
				redirect(303, '/caja/distribuidora');
			}
		}

		return resolve(event);
	}

	const publicRoutes = ['/login', '/logout'];
	const isPublic = publicRoutes.some((route) => pathname.startsWith(route));

	if (!event.locals.user && !isPublic) {
		redirect(303, '/login');
	}

	// Los cajeros no pueden ver el backoffice — redirigir al login con mensaje
	if (event.locals.user && !isPublic && !ADMIN_ROLES.includes(event.locals.user.role)) {
		event.cookies.delete('jwt', { path: '/' });
		redirect(303, '/login?error=no_access');
	}

	return resolve(event);
};
