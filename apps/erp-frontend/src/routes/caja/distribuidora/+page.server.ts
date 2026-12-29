import { reportHandledError } from '$lib/server/report-error';
import { fail } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import { clientService } from '$lib/server/clients';
import { settingsService } from '$lib/server/settings';
import { reportEvent } from '$lib/server/observability';
import { extractSafeErrorCode } from '$lib/observability-sanitize';
import { isValidCashAmount } from '$lib/cash-session-guards';
import type { Actions, PageServerLoad } from './$types';

const CLIENT_PAGE = 200;

// Consumidor Final (CUIT 00000000000) es de la caja local, no se le vende mayorista.
const withoutFinalConsumer = <T extends { cuit: string | null }>(list: T[]) =>
	list.filter((c) => c.cuit !== '00000000000');

const reportSessionError = (err: unknown, requestId: string | undefined, routePattern: string) =>
	reportEvent({ level: 'warn', source: 'db', event: 'caja_session_read_failed', requestId, routePattern, errorCode: extractSafeErrorCode(err) });

export const load: PageServerLoad = async ({ locals, route }) => {
	// A failed session read is reported as sessionError, never as "no session": the page keeps
	// the last known session instead of showing "Abrir Caja" over a cart in progress.
	let sessionError = null as string | null;
	const [session, settings, clients] = await Promise.all([
		cashSessionService.getActive('DISTRIBUIDORA').catch((err) => {
			sessionError = 'No se pudo leer la caja. Reintentando…';
			reportSessionError(err, locals.requestId, route.id);
			return null;
		}),
		settingsService.getSettings().catch((err) => (reportHandledError(err), {
			businessName: 'Sede de Bebidas',
			address: null,
			phone: null,
			ticketFooter: null,
			cardSurchargePercent: 0
		})),
		clientService
			.findAll({ active: true, limit: CLIENT_PAGE })
			.then((r) => ({ clients: withoutFinalConsumer(r.data), truncated: r.total > r.data.length }))
			.catch((err) => (reportHandledError(err), { clients: [], truncated: true }))
	]);

	return { session, sessionError, settings, ...clients };
};

export const actions = {
	// The load only ships the first CLIENT_PAGE clients; past that the page searches here.
	searchClients: async ({ request }) => {
		const q = String((await request.formData()).get('q') ?? '').trim();
		if (!q) return { clients: [] };
		const r = await clientService.findAll({ active: true, search: q, limit: 50 });
		return { clients: withoutFinalConsumer(r.data) };
	},
	open: async ({ request, locals }) => {
		const openingCash = Number(String((await request.formData()).get('openingCash') ?? '').trim() || NaN);
		if (!isValidCashAmount(openingCash)) return fail(400, { openError: 'Ingresá un monto válido (hasta 2 decimales).' });
		try {
			await cashSessionService.open(locals.user!.id, { channel: 'DISTRIBUIDORA', openingCash });
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { openError: err.message });
			throw err;
		}
	}
} satisfies Actions;
