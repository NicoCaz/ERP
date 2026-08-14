import { fail, redirect } from '@sveltejs/kit';
import { login } from '$lib/server/auth';
import type { Actions, PageServerLoad } from './$types';

const CAJA_LOCAL_ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_LOCAL'];
const CAJA_DISTRIB_ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_DISTRIBUIDORA'];

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		if (locals.user.role === 'CAJERO_DISTRIBUIDORA') {
			redirect(303, '/caja/distribuidora');
		}
		redirect(303, '/caja');
	}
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
			const message = err instanceof Error ? err.message : 'Credenciales inválidas.';
			return fail(401, {
				username,
				error: message
			});
		}

		if (![...CAJA_LOCAL_ROLES, ...CAJA_DISTRIB_ROLES].includes(role)) {
			return fail(403, {
				username,
				error: 'Tu usuario no tiene acceso a la caja.'
			});
		}

		cookies.set('jwt', accessToken, {
			path: '/',
			httpOnly: true,
			sameSite: 'lax',
			maxAge: 60 * 60 * 24 * 7
		});

		if (role === 'CAJERO_DISTRIBUIDORA') {
			redirect(303, '/caja/distribuidora');
		}

		redirect(303, '/caja');
	}
} satisfies Actions;
