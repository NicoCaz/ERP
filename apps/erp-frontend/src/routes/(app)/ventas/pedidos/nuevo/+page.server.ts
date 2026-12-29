import { redirect } from '@sveltejs/kit';
import { findQuote, loadOrderOptions, quoteFormValues, submitOrder } from '$lib/server/order-form';
import type { PageServerLoad, Actions } from './$types';

const NO_ACCESS = '/ventas/pedidos?error=no_access';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user?.role === 'ADMIN') redirect(303, NO_ACCESS);

	const options = await loadOrderOptions();

	// "Confirmar pedido" / "Editar presupuesto" on a quote: prefill the form with it.
	const quoteId = url.searchParams.get('quote');
	const found = quoteId ? await findQuote(quoteId) : null;
	// Editing keeps it a quote; otherwise the form opens ready to confirm.
	const quote = found && quoteFormValues(found, url.searchParams.get('edit') === '1');

	return { ...options, quote };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (locals.user?.role === 'ADMIN') redirect(303, NO_ACCESS);
		return submitOrder(request, locals.user?.id, 'backoffice');
	}
};
