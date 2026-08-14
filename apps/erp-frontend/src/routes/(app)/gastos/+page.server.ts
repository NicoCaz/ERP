import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { expenseService } from '$lib/services/expense.service';
import type { PageServerLoad, Actions } from './$types';

import { expenseSchema } from './schema';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const result = await expenseService.findAll({}, options).catch(() => ({ data: [], total: 0 }));
	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof expenseSchema>, any>(zod(expenseSchema));

	return {
		form,
		expenses: result.data
	};
};

export const actions: Actions = {
	create: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof expenseSchema>, any>(request, zod(expenseSchema));

		if (!form.valid) {
			return fail(400, { form, error: '' });
		}

		try {
			await expenseService.create(form.data, options);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al registrar el gasto'
			});
		}

		redirect(303, '/gastos');
	},
	cancel: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		const data = await request.formData();
		const id = data.get('id')?.toString();

		if (!id) {
			return fail(400, { error: 'ID de gasto no especificado' });
		}

		try {
			await expenseService.cancel(id, options);
		} catch (err: any) {
			return fail(400, {
				error: err.message || 'Error al anular el gasto'
			});
		}

		redirect(303, '/gastos');
	}
};
