import { reportHandledError } from '$lib/server/report-error';
import { redirect } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import { loadOrderOptions, submitOrder } from '$lib/server/order-form';
import type { PageServerLoad, Actions } from './$types';

const NO_ACCESS = '/ventas/pedidos?error=no_access';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user?.role === 'ADMIN') redirect(303, NO_ACCESS);

	const options = await loadOrderOptions();

	// "Confirmar pedido" / "Editar presupuesto" on a quote: prefill the form with it.
	const quoteId = url.searchParams.get('quote');
	const found = quoteId ? await orderService.findById(quoteId).catch((err) => (reportHandledError(err), null)) : null;
	const quote = found?.status === 'QUOTE'
		? {
				id: found.id,
				// Editing keeps it a quote; otherwise the form opens ready to confirm.
				edit: url.searchParams.get('edit') === '1',
				clientId: found.quoteName ? '' : found.clientId,
				quoteName: found.quoteName ?? '',
				notes: found.notes ?? '',
				orderNumber: found.orderNumber,
				total: Number(found.total),
				// Null on quotes saved before the terms were kept: the form asks instead of assuming cash.
				paymentMethod: found.quotePaymentMethod,
				surchargePct: Number(found.quoteSurchargePct ?? 0),
				items: found.items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: Number(i.unitPrice) }))
			}
		: null;

	return { ...options, quote };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (locals.user?.role === 'ADMIN') redirect(303, NO_ACCESS);
		return submitOrder(request, locals.user?.id, 'backoffice');
	}
};
