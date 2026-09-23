import { fail } from '@sveltejs/kit';
import { z } from 'zod';
import { settingsService } from '$lib/server/settings';
import { requireAdmin } from '$lib/server/auth';
import type { PageServerLoad, Actions } from './$types';

// Solo estos campos: el resto de la fila (id, whatsappNumber, timestamps) no se toca desde acá.
const settingsSchema = z.object({
	businessName: z.string().max(200),
	address: z.string().max(500),
	phone: z.string().max(100),
	ticketFooter: z.string().max(2000),
	// vacío = 0, como antes; settingsService lo guarda como numeric(5,2)
	cardSurchargePercent: z.coerce
		.number({ invalid_type_error: 'El recargo debe ser un número' })
		.min(0, 'El recargo no puede ser negativo')
		.max(100, 'El recargo no puede superar el 100%')
});

export const load: PageServerLoad = async () => {
	const s = await settingsService.getSettings();
	return {
		settings: {
			businessName: s.businessName,
			address: s.address ?? '',
			phone: s.phone ?? '',
			ticketFooter: s.ticketFooter ?? '',
			cardSurchargePercent: Number(s.cardSurchargePercent)
		}
	};
};

export const actions: Actions = {
	save: async ({ request, locals }) => {
		requireAdmin(locals);
		const parsed = settingsSchema.safeParse(Object.fromEntries(await request.formData()));
		if (!parsed.success) {
			return fail(400, { error: Object.values(parsed.error.flatten().fieldErrors).flat().join(' ') });
		}
		await settingsService.updateSettings(parsed.data);
		return { success: true };
	}
};
