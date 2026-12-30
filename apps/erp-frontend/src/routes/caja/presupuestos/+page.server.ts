import { redirect } from '@sveltejs/kit';
import { listParams } from '$lib/list-params';
import { findQuote, loadOrderOptions, quoteFormValues, submitOrder } from '$lib/server/order-form';
import { orderService } from '$lib/server/orders';
import { settingsService } from '$lib/server/settings';
import type { Actions, PageServerLoad } from './$types';

const HISTORY = '/caja/presupuestos?ver=anteriores';
const none = { history: null, detail: null, options: null };

// Every view lives on this route on purpose: the access rules already let every register role in here.
export const load: PageServerLoad = async ({ url }) => {
	const view = url.searchParams.get('ver');
	if (view === 'anteriores') {
		const { q, page } = listParams(url);
		return { ...none, history: await orderService.findQuotes({ search: q || undefined, page }) };
	}
	if (view) {
		const quote = await findQuote(view);
		if (!quote) redirect(303, HISTORY);
		const { businessName, address, ticketFooter } = await settingsService.getSettings();
		const { id, orderNumber, status, createdAt, quoteName, quotePaymentMethod, notes, total, client } = quote;
		return {
			...none,
			detail: {
				settings: { businessName, address, ticketFooter },
				// Picked by hand: the register never receives costs.
				order: {
					id, orderNumber, status, createdAt, quoteName, quotePaymentMethod, notes, total,
					client: { name: client.name, businessName: client.businessName, cuit: client.cuit, phone: client.phone, address: client.address },
					items: quote.items.map((i) => ({
						id: i.id, quantity: i.quantity, listPrice: i.listPrice, unitPrice: i.unitPrice, subtotal: i.subtotal,
						description: i.description, product: { name: i.product.name }
					})),
					payments: [],
					invoices: []
				}
			}
		};
	}
	const editId = url.searchParams.get('editar');
	const editing = editId ? await findQuote(editId) : null;
	if (editId && !editing) redirect(303, HISTORY);
	return { ...none, options: { ...await loadOrderOptions(), quote: editing && quoteFormValues(editing, true) } };
};

export const actions: Actions = {
	default: ({ request, locals }) => submitOrder(request, locals.user!.id, 'quote-only')
};
