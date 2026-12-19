import { error } from '@sveltejs/kit';
import { catalogService, getWholesaleShareKey } from '$lib/server/catalog';
import { ADMIN_ROLES } from '$lib/labels';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url, locals, setHeaders }) => {
	// Private price list: never cached by proxies, and the ?key never leaks through Referer.
	setHeaders({ 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
	const validKey = getWholesaleShareKey();
	const providedKey = url.searchParams.get('key');
	// A cashier session is not enough: only backoffice roles see the list without the key.
	const isAdmin = Boolean(locals.user && ADMIN_ROLES.includes(locals.user.role));

	if (!isAdmin && providedKey !== validKey) {
		error(403, 'Acceso restringido. Esta lista es privada para clientes autorizados. Solicitá el enlace a la distribuidora.');
	}

	const data = await catalogService.getWholesalePriceList();
	return {
		// Viewers already hold the key (admin session or ?key), so sharing it exposes nothing new.
		shareUrl: `${url.origin}/mayorista?key=${encodeURIComponent(validKey)}`,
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
