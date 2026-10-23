import { error } from '@sveltejs/kit';
import { catalogService, getWholesaleShareKey } from '$lib/server/catalog';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals }) => {
	const validKey = getWholesaleShareKey();
	const providedKey = url.searchParams.get('key');
	const isAdmin = Boolean(locals.user);

	if (!isAdmin && providedKey !== validKey) {
		error(403, 'Acceso restringido. Esta lista es privada para clientes autorizados. Solicitá el enlace a la distribuidora.');
	}

	const data = await catalogService.getWholesalePriceList();
	return {
		items: data.items,
		offers: data.offers,
		settings: {
			businessName: data.settings?.businessName ?? 'Sede de Bebidas',
			phone: data.settings?.phone ?? '',
			whatsappNumber: data.settings?.whatsappNumber ?? data.settings?.phone ?? '',
			address: data.settings?.address ?? ''
		}
	};
};
