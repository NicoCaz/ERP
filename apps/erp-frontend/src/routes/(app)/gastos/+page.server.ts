import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { expenseService } from '$lib/server/expenses';
import { BusinessError } from '$lib/server/catalog';
import { hasExactCents } from '$lib/checkout-guards';
import { isIsoDate } from '$lib/pos-invoicing';
import { listParams } from '$lib/list-params';
import type { PageServerLoad, Actions } from './$types';

const expenseSchema = z.object({
	category: z.enum(['FUEL', 'UTILITIES', 'RENT', 'SALARIES', 'MAINTENANCE', 'SUPPLIERS', 'OTHER']),
	amount: z.coerce
		.number()
		.positive('El monto debe ser mayor a 0')
		.max(9_999_999_999.99, 'El monto es demasiado grande')
		.refine(hasExactCents, 'El monto admite hasta 2 decimales'),
	description: z.string().min(3, 'La descripción debe tener al menos 3 caracteres').max(500),
	date: z
		.string()
		.optional()
		.transform((d) => d || undefined)
		.refine((d) => d === undefined || isIsoDate(d), 'Fecha inválida')
});

export const load: PageServerLoad = async ({ url }) => {
	const { q, page, limit, order, desc } = listParams(url);
	// Default column (date) is newest first unless `?sort=asc`.
	const { data: expenses, total, activeTotal } = await expenseService.findAll({
		page,
		limit,
		search: q || undefined,
		order,
		desc: url.searchParams.has('sort') ? desc : !order
	});
	return { expenses, total, activeTotal, limit };
};

export const actions: Actions = {
	create: async ({ request }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = expenseSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		try {
			await expenseService.create(parsed.data, values.submitKey);
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError) return fail(err.status, { values, error: err.message });
			return fail(400, { values, error: userMessage(err, 'Error al registrar el gasto') });
		}

		// Success (not redirect) so use:enhance resets the form fields.
		return { created: true };
	},
	cancel: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id')?.toString();

		if (!id) {
			return fail(400, { error: 'ID de gasto no especificado' });
		}

		try {
			await expenseService.cancel(id);
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { error: err.message });
			throw err;
		}

		redirect(303, '/gastos');
	}
};
