import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { orderService } from '$lib/server/orders';
import { run } from '$lib/server/catalog';
import { cashSessionService, NoCashSessionOpenError } from '$lib/server/cash-session';
import { requireCajaChannel } from '$lib/server/auth';
import { schema } from '$lib/server/db';
import type { RequestHandler } from './$types';

// status and priceTierId are not accepted from the client: the caja always books a
// confirmed order at the tier createOrder resolves.
const orderSchema = z.object({
	clientId: z.string().uuid('Elegí un cliente.'),
	items: z
		.array(
			z.object({
				productId: z.string().uuid('Producto inválido.'),
				quantity: z.number().int('La cantidad debe ser un número entero.').min(1, 'La cantidad mínima es 1.'),
				unitPrice: z.number().finite().positive('El precio debe ser mayor a 0.').optional(),
				wholesale: z.boolean().optional()
			})
		)
		.min(1, 'El pedido no tiene productos.'),
	payments: z
		.array(
			z.object({
				method: z.enum(schema.paymentMethodEnum.enumValues, { message: 'Medio de pago inválido.' }),
				amount: z.number().finite().positive('El monto del pago debe ser mayor a 0.')
			})
		)
		.min(1, 'Falta el pago.'),
	notes: z.string().optional(),
	emitInvoice: z.boolean().optional(),
	clientRequestId: z.string().uuid().optional()
});

export const POST: RequestHandler = async ({ request, locals }) => {
	requireCajaChannel(locals, 'DISTRIBUIDORA');
	const parsed = orderSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) {
		const { fieldErrors, formErrors } = parsed.error.flatten();
		const first = parsed.error.issues[0]?.message ?? 'Datos del pedido inválidos.';
		return json({ message: first, errors: { ...fieldErrors, _form: formErrors } }, { status: 400 });
	}
	return json(
		await run(async () => {
			const session = await cashSessionService.getActive('DISTRIBUIDORA');
			if (!session) throw NoCashSessionOpenError();
			return orderService.createOrder(
				{ ...parsed.data, status: 'CONFIRMED', channel: 'DISTRIBUIDORA', cashSessionId: session.id },
				locals.user!.id
			);
		})
	);
};
