import { fail } from '@sveltejs/kit';
import { ADMIN_ROLES } from '$lib/labels';
import { parseReconciliationAmount } from '$lib/cash-session-guards';
import { BusinessError } from '$lib/server/catalog';
import { cashSessionService } from '$lib/server/cash-session';
import { loadDaySummary } from '$lib/server/day-summary';
import { reportHandledError, userMessage } from '$lib/server/report-error';
import type { Actions, PageServerLoad } from './$types';

// Desde el backoffice se ve cualquier caja; sin `?caja=` abre la Caja 2, donde se vende (la 1 fue de prueba).
// An unknown `?caja=` is rejected by loadDaySummary instead of silently showing another register.
export const load: PageServerLoad = ({ url }) => {
	const caja = url.searchParams.get('caja') || 'CAJA_2';
	return loadDaySummary(url, caja);
};

export const actions: Actions = {
	reconcile: async ({ request, locals }) => {
		if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) {
			return fail(403, { error: 'Sin permisos para conciliar cierres.' });
		}
		const formData = await request.formData();
		const sessionId = formData.get('sessionId')?.toString() ?? '';
		const rawAmount = formData.get('amount')?.toString() ?? '';
		const note = formData.get('note')?.toString() ?? '';

		const amount = parseReconciliationAmount(rawAmount);
		if (amount === null) {
			return fail(400, {
				error: 'Ingresá un monto de ajuste válido (hasta 2 decimales).',
				reconcileValues: { sessionId, amount: rawAmount, note }
			});
		}

		try {
			await cashSessionService.reconcile(locals.user.id, { sessionId, amount, note });
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError) {
				return fail(err.status, {
					error: err.message,
					reconcileValues: { sessionId, amount: rawAmount, note }
				});
			}
			return fail(400, {
				error: userMessage(err, 'No se pudo guardar la conciliación.'),
				reconcileValues: { sessionId, amount: rawAmount, note }
			});
		}

		return { reconciled: true, sessionId };
	},

	clearReconciliation: async ({ request, locals }) => {
		if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) {
			return fail(403, { error: 'Sin permisos para conciliar cierres.' });
		}
		const formData = await request.formData();
		const sessionId = formData.get('sessionId')?.toString() ?? '';

		try {
			await cashSessionService.clearReconciliation(sessionId);
		} catch (err) {
			reportHandledError(err);
			if (err instanceof BusinessError) {
				return fail(err.status, { error: err.message, sessionId });
			}
			return fail(400, {
				error: userMessage(err, 'No se pudo quitar la conciliación.'),
				sessionId
			});
		}

		return { cleared: true, sessionId };
	}
};
