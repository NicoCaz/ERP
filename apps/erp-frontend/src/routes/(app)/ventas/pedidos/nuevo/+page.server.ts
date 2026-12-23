import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { orderService } from '$lib/server/orders';
import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import { offersService } from '$lib/server/offers';
import { round2 } from '$lib/utils';
import { isUuid } from '$lib/checkout-guards';
import type { PageServerLoad, Actions } from './$types';

const createOrderSchema = z.object({
	clientId: z.string({ required_error: 'Debes seleccionar un cliente' }).uuid('Debes seleccionar un cliente'),
	cartJson: z.string().min(10, 'El carrito no puede estar vacío'),
	notes: z.string().optional().transform((v) => v || undefined),
	paymentMethod: z.enum(['CASH', 'CARD', 'QR', 'TRANSFER', 'ACCOUNT'], { errorMap: () => ({ message: 'Elegí cómo paga el cliente' }) }),
	surchargePct: z.coerce.number().min(0).max(10).default(0),
	emitInvoice: z.literal('on').optional(),
	// Default is a quote: nothing is charged until the order is explicitly confirmed.
	status: z.enum(['QUOTE', 'PENDING', 'CONFIRMED', 'DELIVERED']).default('QUOTE'),
	quoteId: z.string().uuid().optional().or(z.literal('').transform(() => undefined))
});

const cartSchema = z
	.array(
		z.object({
			productId: z.string().uuid('Producto inválido.'),
			quantity: z.number().int('La cantidad debe ser un número entero.').positive('La cantidad mínima es 1.'),
			unitPrice: z.number().finite().positive('El precio debe ser mayor a 0.').optional()
		})
	)
	.min(1, 'El carrito está vacío');

function parseCart(json: string) {
	try {
		return cartSchema.safeParse(JSON.parse(json));
	} catch {
		return cartSchema.safeParse(null);
	}
}

const NO_ACCESS = '/ventas/pedidos?error=no_access';

export const load: PageServerLoad = async ({ locals, url }) => {
	if (locals.user?.role === 'ADMIN') redirect(303, NO_ACCESS);

	// Los dos son selectores: necesitan la lista completa, no la primera pagina.
	const [{ data: clients }, { data: products }, offers] = await Promise.all([
		clientService.findAll({ active: true, limit: 10_000, withBalance: false }),
		catalogService.getProducts({ limit: 10_000 }),
		offersService.getOffers()
	]);

	// "Confirmar pedido" / "Editar presupuesto" on a quote: prefill the form with it.
	const quoteId = url.searchParams.get('quote');
	const found = quoteId ? await orderService.findById(quoteId).catch((err) => (reportHandledError(err), null)) : null;
	const quote = found?.status === 'QUOTE'
		? {
				id: found.id,
				// Editing keeps it a quote; otherwise the form opens ready to confirm.
				edit: url.searchParams.get('edit') === '1',
				clientId: found.clientId,
				notes: found.notes ?? '',
				orderNumber: found.orderNumber,
				total: Number(found.total),
				// Null on quotes saved before the terms were kept: the form asks instead of assuming cash.
				paymentMethod: found.quotePaymentMethod,
				surchargePct: Number(found.quoteSurchargePct ?? 0),
				items: found.items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: Number(i.unitPrice) }))
			}
		: null;

	return { clients, products, offers, quote };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		if (locals.user?.role === 'ADMIN') redirect(303, NO_ACCESS);
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = createOrderSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });
		const form = parsed.data;

		const cart = parseCart(form.cartJson);
		if (!cart.success) {
			return fail(400, { values, error: cart.error.issues[0]?.message ?? 'Carrito inválido' });
		}
		const items = cart.data;

		let order;
		try {
			// Provisional total for the payment line; createOrder recomputes and checks it.
			const total = round2(items.reduce((acc, item) => acc + round2(item.quantity * (item.unitPrice ?? 0)), 0));

			order = await orderService.createOrder(
				{
					clientId: form.clientId,
					items,
					notes: form.notes,
					status: form.status,
					emitInvoice: form.emitInvoice === 'on',
					fromQuoteId: form.quoteId,
					clientRequestId: isUuid(values.submitKey) ? values.submitKey : undefined,
					surchargePct: form.surchargePct,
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
			reportHandledError(err);
			return fail(400, { values, error: userMessage(err, 'Error al procesar la orden') });
		}

		// A saved quote opens so it can be printed and sent to the client.
		redirect(303, form.status === 'QUOTE' && order ? `/ventas/pedidos/${order.id}` : '/ventas/pedidos');
	}
};
