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
	status: z.enum(['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED']).default('CONFIRMED')
});

export const load: PageServerLoad = async ({ locals }) => {
	if (locals.user?.role === 'ADMIN') {
		redirect(303, '/ventas/pedidos?error=no_access');
	}

	// Los dos son selectores: necesitan la lista completa, no la primera pagina.
	const [{ data: clients }, { data: products }, offers] = await Promise.all([
		clientService.findAll({ active: true, limit: 10_000 }),
		catalogService.getProducts({ limit: 10_000 }),
		offersService.getOffers()
	]);

	return { clients, products, offers };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = createOrderSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });
		const form = parsed.data;

		try {
			const items = JSON.parse(form.cartJson);
			if (!Array.isArray(items) || items.length === 0) {
				throw new Error("El carrito está vacío");
			}

			// Calcular total provisorio (el servidor hace el cálculo final, pero requerimos el pago)
			const total = items.reduce((acc: number, item: { quantity: number; unitPrice?: number }) => acc + (item.quantity * (item.unitPrice || 0)), 0);

			await orderService.createOrder(
				{
					clientId: form.clientId,
					items,
					notes: form.notes,
					status: form.status,
					emitInvoice: form.emitInvoice === 'on',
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

		redirect(303, '/ventas/pedidos');
	}
};
