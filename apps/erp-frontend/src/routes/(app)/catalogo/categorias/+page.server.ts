import { reportHandledError } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

const categorySchema = z.object({
	name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres')
});

export const load: PageServerLoad = async () => {
	return { categories: await catalogService.getCategories() };
};

export const actions: Actions = {
	create: async ({ request }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = categorySchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		try {
			await catalogService.createCategory(parsed.data);
		} catch (err) {
			reportHandledError(err);
			return fail(400, { values, error: err instanceof Error ? err.message : 'Error al crear la categoría' });
		}

		redirect(303, '/catalogo/categorias');
	},
	delete: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id')?.toString();

		if (!id) {
			return fail(400, { error: 'ID de categoría no especificado' });
		}

		try {
			await catalogService.deleteCategory(id);
		} catch (err) {
			reportHandledError(err);
			return fail(400, { error: err instanceof Error ? err.message : 'Error al eliminar la categoría' });
		}

		redirect(303, '/catalogo/categorias');
	}
};
