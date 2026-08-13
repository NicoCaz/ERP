import type { Handle } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import { jwtDecode } from 'jwt-decode';

const ALLOWED_POS_ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_LOCAL', 'CAJERO_DISTRIBUIDORA'];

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

	if (event.locals.user && !isPublic) {
		if (!ALLOWED_POS_ROLES.includes(event.locals.user.role)) {
			redirect(303, '/login');
		}

		const isDistribuidora = event.url.pathname.startsWith('/distribuidora');
		const role = event.locals.user.role;

		if (role === 'CAJERO_LOCAL' && isDistribuidora) {
			redirect(303, '/');
		}
		if (role === 'CAJERO_DISTRIBUIDORA' && !isDistribuidora) {
			redirect(303, '/distribuidora');
		}
	}

	return resolve(event);
};
