import { reportHandledError, userMessage } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { orderService } from '$lib/server/orders';
import { clientService } from '$lib/server/clients';
import { catalogService } from '$lib/server/catalog';
import { offersService } from '$lib/server/offers';
import { round2 } from '$lib/utils';
import { isUuid } from '$lib/checkout-guards';

const createOrderSchema = z.object({
	clientId: z.string().uuid('Debes seleccionar un cliente').optional(),
	quoteName: z.string().trim().min(1, 'Ingresá un nombre para el presupuesto.').max(120, 'El nombre admite hasta 120 caracteres.').optional(),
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

export async function loadOrderOptions() {
	// Los dos son selectores: necesitan la lista completa, no la primera pagina.
	const [{ data: clients }, { data: products }, offers] = await Promise.all([
		clientService.findAll({ active: true, limit: 10_000, withBalance: false }),
		catalogService.getProducts({ limit: 10_000 }),
		offersService.getOffers()
	]);

	return {
		clients: clients.map(({ id, name, businessName, cuit }) => ({ id, name, businessName, cuit })),
		products: products.map(({ id, name, sku, barcode, prices }) => ({
			id, name, sku, barcode,
			prices: prices.map(({ price, priceTier }) => ({
				price, priceTier: { name: priceTier.name, isDefault: priceTier.isDefault }
			}))
		})),
		offers: offers.map(({ id, name, type, discountType, totalPrice, payQuantity, discountPercent, items }) => ({
			id, name, type, discountType, totalPrice, payQuantity, discountPercent,
			items: items.map(({ productId, quantity }) => ({ productId, quantity }))
		}))
	};
}

/** An open quote, or null when it does not exist or is no longer a quote. */
export async function findQuote(id: string) {
	if (!isUuid(id)) return null;
	const order = await orderService.findById(id).catch((err) => (reportHandledError(err), null));
	return order?.status === 'QUOTE' ? order : null;
}

/** A saved quote as the order form reads it. */
export const quoteFormValues = (quote: NonNullable<Awaited<ReturnType<typeof findQuote>>>, edit: boolean) => ({
	id: quote.id,
	edit,
	clientId: quote.quoteName ? '' : quote.clientId,
	quoteName: quote.quoteName ?? '',
	notes: quote.notes ?? '',
	orderNumber: quote.orderNumber,
	total: Number(quote.total),
	// Null on quotes saved before the terms were kept: the form asks instead of assuming cash.
	paymentMethod: quote.quotePaymentMethod,
	surchargePct: Number(quote.quoteSurchargePct ?? 0),
	items: quote.items.map((i) => ({ productId: i.productId, quantity: i.quantity, unitPrice: Number(i.unitPrice) }))
});

export async function submitOrder(request: Request, userId: string | undefined, mode: 'backoffice' | 'quote-only') {
	const values = Object.fromEntries(await request.formData()) as Record<string, string>;
	// Caja only saves quotes: it never charges. `quoteId` replaces another open quote (createOrder checks it is one).
	if (mode === 'quote-only') {
		values.status = 'QUOTE';
		delete values.emitInvoice;
	}
	const parsed = createOrderSchema.safeParse(values);
	if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });
	const form = parsed.data;
	if (!!form.clientId === !!form.quoteName) {
		return fail(400, { values, error: 'Seleccioná un cliente registrado o escribí el nombre del cliente ocasional.' });
	}
	if (form.quoteName && form.paymentMethod === 'ACCOUNT') {
		return fail(400, { values, error: 'Para usar cuenta corriente seleccioná un cliente registrado.' });
	}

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
				clientId: form.clientId ?? await clientService.finalConsumerId(),
				...(form.quoteName && { quoteName: form.quoteName }),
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
			userId
		);
	} catch (err) {
		reportHandledError(err);
		return fail(400, { values, error: userMessage(err, 'Error al procesar la orden') });
	}

	if (mode === 'quote-only') {
		if (!order) return fail(500, { values, error: 'No se pudo verificar el presupuesto.' });
		redirect(303, `/caja/presupuestos?ver=${order.id}`);
	}

	// A saved quote opens so it can be printed and sent to the client.
	redirect(303, form.status === 'QUOTE' && order ? `/ventas/pedidos/${order.id}` : '/ventas/pedidos');
}
