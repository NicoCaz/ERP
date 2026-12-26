import { listParams } from '$lib/list-params';
import { loadOrderOptions, submitOrder } from '$lib/server/order-form';
import { orderService } from '$lib/server/orders';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	// Same route on purpose: the access rules already let every register role in here.
	if (url.searchParams.get('ver') === 'anteriores') {
		const { q, page } = listParams(url);
		return { history: await orderService.findQuotes({ search: q || undefined, page }), options: null };
	}
	return { history: null, options: { ...await loadOrderOptions(), quote: null } };
};

export const actions: Actions = {
	default: ({ request, locals }) => submitOrder(request, locals.user!.id, 'quote-only')
};
