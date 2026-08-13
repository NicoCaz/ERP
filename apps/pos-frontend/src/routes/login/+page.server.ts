import { fail, redirect } from '@sveltejs/kit';
import { api } from '$lib/services/api';
import { jwtDecode } from 'jwt-decode';
import type { Actions, PageServerLoad } from './$types';

const CAJA_LOCAL_ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_LOCAL'];
const CAJA_DISTRIB_ROLES = ['PROPIETARIO', 'ADMIN', 'CAJERO_DISTRIBUIDORA'];

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user) {
		if (locals.user.role === 'CAJERO_DISTRIBUIDORA') {
			redirect(303, '/distribuidora');
		}
		redirect(303, '/');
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
		try {
			const res = await api.post<{ accessToken: string }>('/auth/login', {
				username,
				password
			});
			accessToken = res.accessToken;
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Credenciales inválidas.';
			return fail(401, {
				username,
				error: message
			});
		}

		const decoded = jwtDecode<{ role: string }>(accessToken);

		if (![...CAJA_LOCAL_ROLES, ...CAJA_DISTRIB_ROLES].includes(decoded.role)) {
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

		if (decoded.role === 'CAJERO_DISTRIBUIDORA') {
			redirect(303, '/distribuidora');
		}

		redirect(303, '/');
	}
} satisfies Actions;
