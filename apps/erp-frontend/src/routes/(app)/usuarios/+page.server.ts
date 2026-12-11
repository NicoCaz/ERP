import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { usersService } from '$lib/server/users';
import { requireAdmin } from '$lib/server/auth';
import { BusinessError } from '$lib/server/catalog';
import { ROLES } from '$lib/labels';
import type { PageServerLoad, Actions } from './$types';

const createSchema = z.object({
	username: z.string().min(1),
	password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres.'),
	role: z.enum(ROLES)
});
const passwordSchema = z.object({
	id: z.string().uuid(),
	password: z.string().min(6, 'La contraseña debe tener al menos 6 caracteres.')
});
const roleSchema = z.object({ id: z.string().uuid(), role: z.enum(ROLES) });
const toggleSchema = z.object({ id: z.string().uuid(), isActive: z.enum(['true', 'false']) });

/** Un BusinessError (usuario duplicado, no encontrado, cambio no permitido) vuelve como mensaje; el resto sigue de largo. */
async function save(fn: () => Promise<unknown>, key: 'error' | 'createError' | 'passwordError') {
	try {
		await fn();
	} catch (err) {
		if (err instanceof BusinessError) return fail(err.status, { [key]: err.message });
		throw err;
	}
}

export const load: PageServerLoad = async () => {
	return { users: await usersService.findAll() };
};

export const actions: Actions = {
	create: async ({ request, locals }) => {
		requireAdmin(locals);
		const parsed = createSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) {
			return fail(400, {
				createError: parsed.error.flatten().fieldErrors.password?.[0] ?? 'Todos los campos son obligatorios.'
			});
		}
		return save(() => usersService.create(parsed.data, locals.user!), 'createError');
	},

	password: async ({ request, locals }) => {
		requireAdmin(locals);
		const parsed = passwordSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) {
			return fail(400, { passwordError: parsed.error.flatten().fieldErrors.password?.[0] ?? 'Datos inválidos.' });
		}
		const { id, password } = parsed.data;
		return save(() => usersService.update(id, { password }, locals.user!), 'passwordError');
	},

	role: async ({ request, locals }) => {
		requireAdmin(locals);
		const parsed = roleSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Rol inválido.' });
		const { id, role } = parsed.data;
		return save(() => usersService.update(id, { role }, locals.user!), 'error');
	},

	toggle: async ({ request, locals }) => {
		requireAdmin(locals);
		const parsed = toggleSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) return fail(400, { error: 'Datos inválidos.' });
		const { id, isActive } = parsed.data;
		return save(() => usersService.update(id, { isActive: isActive === 'true' }, locals.user!), 'error');
	}
};
