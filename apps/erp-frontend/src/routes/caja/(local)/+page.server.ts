import { fail } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import { settingsService } from '$lib/server/settings';
import { offersService } from '$lib/server/offers';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const userId = locals.user!.id;

	// Los .catch mantienen la caja en pie si la base parpadea: el POS re-carga en cada foco
	// de ventana y un error acá tiraría la pantalla de error con el ticket a medio armar.
	const [session, settings, offers] = await Promise.all([
		cashSessionService.getActive(userId, 'LOCAL').catch(() => null),
		settingsService.getSettings().catch(() => ({
			businessName: 'Sede de Bebidas',
			address: null,
			phone: null,
			ticketFooter: null,
			cardSurchargePercent: 0
		})),
		offersService.getOffers(false).catch(() => [])
	]);

	return { session, settings, offers };
};

export const actions = {
	open: async ({ request, locals }) => {
		const openingCash = parseFloat(String((await request.formData()).get('openingCash')));
		if (!Number.isFinite(openingCash) || openingCash < 0) return fail(400, { openError: 'Ingresá un monto válido.' });
		try {
			await cashSessionService.open(locals.user!.id, { channel: 'LOCAL', openingCash });
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { openError: err.message });
			throw err;
		}
	}
} satisfies Actions;
