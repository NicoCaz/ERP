import type { Handle } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import { jwtDecode } from 'jwt-decode';

const ADMIN_ROLES = ['PROPIETARIO', 'ADMIN'];

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get('jwt');
	event.locals.user = null;

	if (token) {
		try {
			const decoded = jwtDecode<{ sub: string; username: string; role: string; exp: number }>(token);

			if (decoded.exp * 1000 > Date.now()) {
				event.locals.user = {
					id: decoded.sub,
					username: decoded.username,
					role: decoded.role
				};
			} else {
				event.cookies.delete('jwt', { path: '/' });
			}
		} catch {
			event.cookies.delete('jwt', { path: '/' });
		}
	}

	const publicRoutes = ['/login'];
	const isPublic = publicRoutes.some((route) => event.url.pathname.startsWith(route));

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
