import { reportHandledError } from '$lib/server/report-error';
import { fail } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { reportEvent } from '$lib/server/observability';
import { extractSafeErrorCode } from '$lib/observability-sanitize';
import { offersService } from '$lib/server/offers';
import { isValidCashAmount, parseCajaNumber } from '$lib/cash-session-guards';
import type { Actions, PageServerLoad } from './$types';

const reportSessionError = (err: unknown, requestId: string | undefined, routePattern: string) =>
	reportEvent({ level: 'warn', source: 'db', event: 'caja_session_read_failed', requestId, routePattern, errorCode: extractSafeErrorCode(err) });

export const load: PageServerLoad = async ({ cookies, url, locals, route }) => {
	const cajaParam = url.searchParams.get('caja');
	let cajaNumber = cajaParam ? parseInt(cajaParam, 10) : parseInt(cookies.get('caja_terminal') || '1', 10);
	if (isNaN(cajaNumber) || cajaNumber < 1) cajaNumber = 1;

	if (cajaParam) {
		cookies.set('caja_terminal', String(cajaNumber), {
			path: '/',
			maxAge: 60 * 60 * 24 * 365,
			httpOnly: false,
			sameSite: 'lax'
		});
	}

	// Los .catch mantienen la caja en pie si la base parpadea: el POS re-carga en cada foco
	// de ventana y un error acá tiraría la pantalla de error con el ticket a medio armar.
	// A failed session read is reported as sessionError, never as "no session": the page keeps
	// the last known session instead of showing "Abrir Caja".
	let sessionError = null as string | null;
	const [session, settings, offers] = await Promise.all([
		cashSessionService.getActive('LOCAL', cajaNumber).catch((err) => {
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
		offersService.getOffers(false).catch((err) => (reportHandledError(err), []))
	]);

	return { session, sessionError, settings, offers, cajaNumber };
};

export const actions = {
	open: async ({ request, locals, cookies }) => {
		const form = await request.formData();
		const openingCash = Number(String(form.get('openingCash') ?? '').trim() || NaN);
		const cajaNumber = parseCajaNumber(form.get('cajaNumber') || cookies.get('caja_terminal') || '1', 'LOCAL');
		if (!isValidCashAmount(openingCash)) return fail(400, { openError: 'Ingresá un monto válido (hasta 2 decimales).' });
		if (cajaNumber === null) return fail(400, { openError: 'Número de caja inválido. Usá una caja del 1 al 4.' });
		try {
			await cashSessionService.open(locals.user!.id, { channel: 'LOCAL', openingCash, cajaNumber });
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { openError: err.message });
			throw err;
		}
	}
} satisfies Actions;
