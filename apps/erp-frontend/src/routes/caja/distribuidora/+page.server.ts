import { fail } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import { clientService } from '$lib/server/clients';
import { settingsService } from '$lib/server/settings';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ locals }) => {
	const [session, settings, clients] = await Promise.all([
		cashSessionService.getActive(locals.user!.id, 'DISTRIBUIDORA').catch(() => null),
		settingsService.getSettings().catch(() => ({
			businessName: 'Sede de Bebidas',
			address: null,
			phone: null,
			ticketFooter: null,
			cardSurchargePercent: 0
		})),
		// Consumidor Final (CUIT 00000000000) es de la caja local, no se le vende mayorista.
		clientService
			.findAll({ active: true, limit: 200 })
			.then((r) => r.data.filter((c) => c.cuit !== '00000000000'))
			.catch(() => [])
	]);

	return { session, settings, clients };
};

export const actions = {
	open: async ({ request, locals }) => {
		const openingCash = parseFloat(String((await request.formData()).get('openingCash')));
		if (!Number.isFinite(openingCash) || openingCash < 0) return fail(400, { openError: 'Ingresá un monto válido.' });
		try {
			await cashSessionService.open(locals.user!.id, { channel: 'DISTRIBUIDORA', openingCash });
		} catch (err) {
			if (err instanceof BusinessError) return fail(err.status, { openError: err.message });
			throw err;
		}
	}
} satisfies Actions;
