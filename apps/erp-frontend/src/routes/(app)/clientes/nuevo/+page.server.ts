import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import type { PageServerLoad, Actions } from './$types';

import { clientSchema } from './schema';

export const load: PageServerLoad = async () => {
	const priceTiers = await catalogService.getPriceTiers().catch(() => []);

	// Default a la primera lista si existe
	const defaultTierId = priceTiers.find((p) => p.isDefault)?.id || priceTiers[0]?.id || '';

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof clientSchema>, any>({ priceTierId: defaultTierId }, zod(clientSchema));

	return {
		form,
		priceTiers
	};
};

export const actions: Actions = {
	default: async ({ request }) => {
		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof clientSchema>, any>(request, zod(clientSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			await clientService.create({
				...form.data,
				// Zod puede devolver literal vacío, lo limpiamos para el backend
				businessName: form.data.businessName || undefined,
				phone: form.data.phone || undefined,
				address: form.data.address || undefined,
				cuit: form.data.cuit || undefined,
				email: form.data.email || undefined
			});
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al crear el cliente'
			});
		}

		redirect(303, '/clientes');
	}
};
