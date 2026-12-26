import { loadOrderOptions, submitOrder } from '$lib/server/order-form';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({
	...await loadOrderOptions(),
	quote: null
});

export const actions: Actions = {
	default: ({ request, locals }) => submitOrder(request, locals.user!.id, 'quote-only')
};
