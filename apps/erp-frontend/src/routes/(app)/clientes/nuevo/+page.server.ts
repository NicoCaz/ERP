import { reportHandledError } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

import { clientSchema } from './schema';

export const load: PageServerLoad = async () => {
	const priceTiers = await catalogService.getPriceTiers();
	// Default: la lista por defecto, o la primera si no hay
	const priceTierId = priceTiers.find((p) => p.isDefault)?.id || priceTiers[0]?.id || '';
	return { priceTiers, priceTierId };
};

export const actions: Actions = {
	default: async ({ request }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = clientSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });

		try {
			await clientService.create(parsed.data);
		} catch (err) {
			reportHandledError(err);
			return fail(400, { values, error: err instanceof Error ? err.message : 'Error al crear el cliente' });
		}

		redirect(303, '/clientes');
	}
};
