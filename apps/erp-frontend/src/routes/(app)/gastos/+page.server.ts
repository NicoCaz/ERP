import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { expenseService } from '$lib/server/expenses';
import type { PageServerLoad, Actions } from './$types';

import { expenseSchema } from './schema';

export const load: PageServerLoad = async ({ url }) => {
	const page = Number(url.searchParams.get('page')) || 1;
	const limit = Number(url.searchParams.get('limit')) || 50;

	const result = await expenseService
		.findAll({ page, limit })
		.catch(() => ({ data: [], total: 0 }));
	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof expenseSchema>, any>(zod(expenseSchema));

	return {
		form,
		expenses: result.data,
		total: result.total,
		page,
		limit
	};
};

export const actions: Actions = {
	create: async ({ request }) => {
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof expenseSchema>, any>(request, zod(expenseSchema));

		if (!form.valid) {
			return fail(400, { form, error: '' });
		}

		try {
			await expenseService.create(form.data);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al registrar el gasto'
			});
		}

		redirect(303, '/gastos');
	},
	cancel: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id')?.toString();

		if (!id) {
			return fail(400, { error: 'ID de gasto no especificado' });
		}

		try {
			await expenseService.cancel(id);
		} catch (err: any) {
			return fail(400, {
				error: err.message || 'Error al anular el gasto'
			});
		}

		redirect(303, '/gastos');
	}
};
