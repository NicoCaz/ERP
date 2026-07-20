import { fail, redirect } from '@sveltejs/kit';
import { superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { z } from 'zod';
import { clientService } from '$lib/services/client.service';
import { catalogService } from '$lib/services/catalog.service';
import type { PageServerLoad, Actions } from './$types';

import { clientSchema } from './schema';

export const load: PageServerLoad = async ({ cookies, fetch }) => {
	const token = cookies.get('jwt');
	const options = { token, fetch };

	const priceTiers = await catalogService.getPriceTiers(options).catch(() => []);
	
	// Default a la primera lista si existe
	const defaultTierId = priceTiers.find((p: any) => p.isDefault)?.id || priceTiers[0]?.id || '';

	// @ts-expect-error Zod version mismatch
	const form = await superValidate<z.infer<typeof clientSchema>, any>({ priceTierId: defaultTierId }, zod(clientSchema));

	return {
		form,
		priceTiers
	};
};

export const actions: Actions = {
	default: async ({ request, cookies, fetch }) => {
		const token = cookies.get('jwt');
		const options = { token, fetch };

		// @ts-expect-error Zod version mismatch
		const form = await superValidate<z.infer<typeof clientSchema>, any>(request, zod(clientSchema));

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			await clientService.create({
				...form.data,
				// Zod puede devolver literal vacío, lo limpiamos para el backend
				cuit: form.data.cuit || undefined,
				email: form.data.email || undefined,
			}, options);
		} catch (err: any) {
			return fail(400, {
				form,
				error: err.message || 'Error al crear el cliente'
			});
		}

		redirect(303, '/clientes');
	}
};
