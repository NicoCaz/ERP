import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { catalogService } from '$lib/services/catalog.service';
import type { PageServerLoad, Actions } from './$types';

import { categorySchema } from './schema';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const categories = await catalogService.getCategories(options).catch(() => []);
	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof categorySchema>, any>(zod(categorySchema));

	return {
		form,
		categories
	};
};

export const actions: Actions = {
	create: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof categorySchema>, any>(request, zod(categorySchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			await catalogService.createCategory(form.data, options);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al crear la categoría'
			});
		}

		redirect(303, '/catalogo/categorias');
	},
	delete: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		const data = await request.formData();
		const id = data.get('id')?.toString();

		if (!id) {
			return fail(400, { error: 'ID de categoría no especificado' });
		}

		try {
			await catalogService.deleteCategory(id, options);
		} catch (err: any) {
			return fail(400, {
				error: err.message || 'Error al eliminar la categoría'
			});
		}

		redirect(303, '/catalogo/categorias');
	}
};
