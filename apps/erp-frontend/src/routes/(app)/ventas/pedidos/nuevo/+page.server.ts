import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { orderService } from '$lib/server/orders';
import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import { offersService } from '$lib/server/offers';
import type { PageServerLoad, Actions } from './$types';

const createOrderSchema = z.object({
	clientId: z.string({ required_error: 'Debes seleccionar un cliente' }).uuid('Debes seleccionar un cliente'),
	cartJson: z.string().min(10, 'El carrito no puede estar vacío'),
	notes: z.string().optional().transform((v) => v || undefined),
	paymentMethod: z.enum(['CASH', 'CARD', 'QR', 'TRANSFER', 'ACCOUNT']).default('CASH'),
	emitInvoice: z.literal('on').optional(),
	// Default is a quote: nothing is charged until the order is explicitly confirmed.
	status: z.enum(['QUOTE', 'PENDING', 'CONFIRMED', 'DELIVERED']).default('QUOTE'),
	quoteId: z.string().uuid().optional().or(z.literal('').transform(() => undefined))
});

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user?.role === 'ADMIN') {
		redirect(303, '/ventas/pedidos?error=no_access');
	}

	// Los dos son selectores: necesitan la lista completa, no la primera pagina.
	const [{ data: clients }, { data: products }, offers] = await Promise.all([
		clientService.findAll({ active: true, limit: 10_000 }),
		catalogService.getProducts({ limit: 10_000 }),
		offersService.getOffers()
	]);

	// "Confirmar pedido" / "Editar presupuesto" on a quote: prefill the form with it.
	const quoteId = url.searchParams.get('quote');
	const found = quoteId ? await orderService.findById(quoteId).catch(() => null) : null;
	const quote = found?.status === 'QUOTE'
		? {
				id: found.id,
				// Editing keeps it a quote; otherwise the form opens ready to confirm.
				edit: url.searchParams.get('edit') === '1',
				clientId: found.clientId,
				notes: found.notes ?? '',
				items: found.items.map((i) => ({ productId: i.productId, quantity: i.quantity }))
			}
		: null;

	return { clients, products, offers, quote };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = createOrderSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });
		const form = parsed.data;

		let order;
		try {
			const items = JSON.parse(form.cartJson);
			if (!Array.isArray(items) || items.length === 0) {
				throw new Error("El carrito está vacío");
			}

			// Calcular total provisorio (el servidor hace el cálculo final, pero requerimos el pago)
			const total = items.reduce((acc: number, item: { quantity: number; unitPrice?: number }) => acc + (item.quantity * (item.unitPrice || 0)), 0);

			order = await orderService.createOrder(
				{
					clientId: form.clientId,
					items,
					notes: form.notes,
					status: form.status,
					emitInvoice: form.emitInvoice === 'on',
					fromQuoteId: form.quoteId,
					payments: [
						{
							method: form.paymentMethod,
							amount: total
						}
					]
				},
				locals.user?.id
			);
		} catch (err) {
			return fail(400, { values, error: err instanceof Error ? err.message : 'Error al procesar la orden' });
		}

		// A saved quote opens so it can be printed and sent to the client.
		redirect(303, form.status === 'QUOTE' && order ? `/ventas/pedidos/${order.id}` : '/ventas/pedidos');
	}
};
