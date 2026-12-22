import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { login, InvalidCredentialsError } from '$lib/server/auth';
import { ADMIN_ROLES } from '$lib/labels';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user) {
		redirect(303, '/');
	}

	const error = url.searchParams.get('error');
	return {
		urlError: error === 'no_access' ? 'Esta pantalla es solo para administradores.' : null
	};
};

export const actions = {
	default: async ({ request, cookies }) => {
		const data = await request.formData();
		const username = data.get('username')?.toString();
		const password = data.get('password')?.toString();

		if (!username || !password) {
			return fail(400, {
				username,
				error: 'El usuario y la contraseña son requeridos.'
			});
		}

		let accessToken: string;
		let role: string;
		try {
			const res = await login(username, password);
			accessToken = res.accessToken;
			role = res.user.role;
		} catch (err) {
			reportHandledError(err);
			return fail(err instanceof InvalidCredentialsError ? 401 : 500, {
				username,
				error: userMessage(err, 'No pudimos iniciar sesión. Probá de nuevo en un momento.')
			});
		}

		if (!ADMIN_ROLES.includes(role)) {
			return fail(403, {
				username,
				error: 'Tu usuario no tiene acceso al panel de administración. Usá la app de Caja.'
			});
		}

		cookies.set('jwt', accessToken, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 7
		});

		redirect(303, '/');
	}
} satisfies Actions;
