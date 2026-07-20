import type { Handle } from '@sveltejs/kit';
import { redirect } from '@sveltejs/kit';
import { jwtDecode } from 'jwt-decode';

export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get('jwt');
	event.locals.user = null;

	if (token) {
		try {
			const decoded = jwtDecode<{ sub: string; username: string; role: string; exp: number }>(token);
			
			// Verificar si expiró
			if (decoded.exp * 1000 > Date.now()) {
				event.locals.user = {
					id: decoded.sub,
					username: decoded.username,
					role: decoded.role
				};
			} else {
				// Token expirado, limpiamos la cookie
				event.cookies.delete('jwt', { path: '/' });
			}
		} catch (e) {
			// Token inválido, limpiamos
			event.cookies.delete('jwt', { path: '/' });
		}
	}

	// Rutas públicas
	const publicRoutes = ['/login'];
	const isPublic = publicRoutes.some(route => event.url.pathname.startsWith(route));

	// Auth Guard
	if (!event.locals.user && !isPublic) {
		redirect(303, '/login');
	}

	return resolve(event);
};
