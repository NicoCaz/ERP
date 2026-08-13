import { fail, redirect } from '@sveltejs/kit';
import { api } from '$lib/services/api';
import type { Actions, PageServerLoad } from './$types';
import { jwtDecode } from 'jwt-decode';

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

		try {
			const res = await api.post<{ accessToken: string }>('/auth/login', {
				username,
				password
			});

			cookies.set('jwt', res.accessToken, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				maxAge: 60 * 60 * 24 * 7
			});

			const decoded = jwtDecode<{ role: string }>(res.accessToken);
			if (decoded.role === 'CAJERO_DISTRIBUIDORA') {
				redirect(303, '/distribuidora');
			}
		} catch (err) {
			const message = err instanceof Error ? err.message : 'Credenciales inválidas.';
			return fail(401, {
				username,
				error: message
			});
		}

		redirect(303, '/');
	}
} satisfies Actions;
