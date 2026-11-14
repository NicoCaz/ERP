import type { Handle } from '@sveltejs/kit';
import { redirect, error, json } from '@sveltejs/kit';
import { verifyToken, signToken } from '$lib/server/auth';
import { ADMIN_ROLES, CAJA_ROLES } from '$lib/labels';

const ADMIN_HOST = 'admin.sededebebidas.com.ar';
const CAJA_HOST = 'caja.sededebebidas.com.ar';

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get('jwt');
	event.locals.user = token ? await verifyToken(token) : null;
	if (token && !event.locals.user) event.cookies.delete('jwt', { path: '/' });

	const host = event.request.headers.get('x-forwarded-host') ?? event.url.hostname;
	const pathname = event.url.pathname;
	const isCajaApi = pathname.startsWith('/caja/api/');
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
			if (isCajaApi) return json({ message: 'Tu sesión venció. Iniciá sesión en otra pestaña y volvé a confirmar la venta.' }, { status: 401 });
			redirect(303, '/caja/login');
		}

		if (event.locals.user && !isPublic) {
			if (!CAJA_ROLES.includes(event.locals.user.role)) {
				event.cookies.delete('jwt', { path: '/' });
				if (isCajaApi) return json({ message: 'Tu usuario no tiene acceso a la caja.' }, { status: 403 });
				redirect(303, '/caja/login');
			}

			const isDistribuidora = pathname.startsWith('/caja/distribuidora');
			const role = event.locals.user.role;

			if (role === 'CAJERO_LOCAL' && isDistribuidora) {
				redirect(303, '/caja');
			}
			if (role === 'CAJERO_DISTRIBUIDORA' && !isDistribuidora && !isCajaApi) {
				redirect(303, '/caja/distribuidora');
			}
		}

		if (event.locals.user) {
			// Caja sigue abierta hasta logout. El navegador limita las cookies a 400
			// días: renovamos ese plazo con el uso, sin vencimiento dentro del JWT.
			event.cookies.set('jwt', signToken(event.locals.user, true), {
				path: '/', httpOnly: true, sameSite: 'lax', maxAge: 60 * 60 * 24 * 400
			});
		}
		return resolve(event);
	}

	const publicRoutes = ['/login', '/logout', '/mayorista', '/api/public'];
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
