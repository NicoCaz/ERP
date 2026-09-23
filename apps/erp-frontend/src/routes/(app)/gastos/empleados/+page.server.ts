import { cashSessionService } from '$lib/server/cash-session';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const from = url.searchParams.get('from') ?? '';
	const to = url.searchParams.get('to') ?? '';
	const payee = url.searchParams.get('payee') ?? '';

	const result = await cashSessionService.listSalaryPayments({
		from: from || undefined,
		to: to || undefined,
		payee: payee || undefined
	});

	return {
		payments: result.payments,
		totals: result.totals,
		from,
		to,
		payee
	};
};
