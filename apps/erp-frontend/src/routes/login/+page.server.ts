import { fail, redirect } from '@sveltejs/kit';
import { api } from '$lib/services/api';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	// Si ya está logueado, redirigir al dashboard
	if (locals.user) {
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

			// Guardar el JWT en una cookie HttpOnly
			cookies.set('jwt', res.accessToken, {
				path: '/',
				httpOnly: true,
				sameSite: 'lax',
				maxAge: 60 * 60 * 24 * 7 // 1 semana
			});
		} catch (err: any) {
			return fail(401, {
				username,
				error: err.message || 'Credenciales inválidas.'
			});
		}

		// Si el login fue exitoso, redirigimos al dashboard
		redirect(303, '/');
	}
} satisfies Actions;
