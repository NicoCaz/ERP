import { reportHandledError } from '$lib/server/report-error';
import { error, fail, redirect } from '@sveltejs/kit';
import { isIsoDate, todayInArgentina } from '$lib/pos-invoicing';
import { cashSessionService } from '$lib/server/cash-session';
import { cashEmployeeService } from '$lib/server/cash-employees';
import { BusinessError } from '$lib/server/catalog';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	// Default: the current month in Argentina, so the page never loads every payment ever made.
	const today = todayInArgentina();
	const from = url.searchParams.get('from') || `${today.slice(0, 7)}-01`;
	const to = url.searchParams.get('to') || today;
	if (!isIsoDate(from) || !isIsoDate(to)) error(400, 'Fecha invalida. Usa YYYY-MM-DD.');
	const payee = url.searchParams.get('payee') ?? '';

	const [result, employees] = await Promise.all([
		cashSessionService.listSalaryPayments({
			from: from || undefined,
			to: to || undefined,
			payee: payee || undefined
		}),
		cashEmployeeService.list()
	]);

	return {
		payments: result.payments,
		totals: result.totals,
		employees,
		from,
		to,
		payee
	};
};

export const actions: Actions = {
	create: async ({ request }) => {
		const data = await request.formData();
		const name = data.get('name')?.toString() ?? '';

		try {
			await cashEmployeeService.create(name);
			return { created: true };
		} catch (err) {
			reportHandledError(err);
			const status = err instanceof BusinessError ? err.status : 400;
			return fail(status, {
				employeeError: err instanceof Error ? err.message : 'No se pudo agregar el empleado.',
				createName: name
			});
		}
	},

	rename: async ({ request, url }) => {
		const data = await request.formData();
		const id = data.get('id')?.toString() ?? '';
		const name = data.get('name')?.toString() ?? '';

		if (!id) return fail(400, { employeeError: 'ID de empleado no especificado.' });

		let result;
		try {
			result = await cashEmployeeService.rename(id, name);
		} catch (err) {
			reportHandledError(err);
			const status = err instanceof BusinessError ? err.status : 400;
			return fail(status, {
				employeeError: err instanceof Error ? err.message : 'No se pudo renombrar el empleado.',
				editingId: id,
				editingName: name
			});
		}

		const currentPayee = url.searchParams.get('payee');
		if (currentPayee && currentPayee.toLowerCase() === result.previousName.toLowerCase()) {
			const nextParams = new URLSearchParams(url.searchParams);
			nextParams.set('payee', result.employee.name);
			redirect(303, `${url.pathname}?${nextParams.toString()}`);
		}

		return { renamed: true };
	},

	toggle: async ({ request }) => {
		const data = await request.formData();
		const id = data.get('id')?.toString() ?? '';
		const nextActive = data.get('isActive')?.toString() === 'true';

		if (!id) return fail(400, { employeeError: 'ID de empleado no especificado.' });

		try {
			await cashEmployeeService.setActive(id, nextActive);
			return { toggled: true };
		} catch (err) {
			reportHandledError(err);
			const status = err instanceof BusinessError ? err.status : 400;
			return fail(status, {
				employeeError: err instanceof Error ? err.message : 'No se pudo actualizar el empleado.'
			});
		}
	}
};
