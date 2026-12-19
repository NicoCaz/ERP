import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { parseSalesChannel } from '$lib/server/cash-session';
import { requireCajaChannel } from '$lib/server/auth';
import { VARIABLE_SKUS } from '$lib/pos-sale-lines';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const cajaNumber = Number(url.searchParams.get('caja') || cookies.get('caja_terminal')) || 1;
	return json(
		await run(() => {
			const channel = parseSalesChannel(url.searchParams.get('channel') || 'LOCAL');
			requireCajaChannel(locals, channel);
			return posService.getSessionSales(channel, undefined, cajaNumber);
		})
	);
};

// Business rules (prices, offers, payment total, surcharge range) stay in posService.
const saleSchema = z.object({
	items: z
		.array(
			z.object({
				productId: z.string().uuid('Producto inválido.').optional(),
				variableSku: z.enum(VARIABLE_SKUS, { message: 'Producto variable inválido.' }).optional(),
				quantity: z.number().int('La cantidad debe ser un número entero.').min(1, 'La cantidad mínima es 1.'),
				description: z.string().optional(),
				unitPrice: z.number().finite().optional(),
				unitSurcharge: z.number().finite().positive('El recargo debe ser mayor a 0.').optional(),
				surchargeReason: z.string().max(200, 'El motivo del recargo es demasiado largo.').optional(),
				wholesale: z.boolean().optional()
			})
		)
		.min(1, 'La venta no tiene productos.'),
	payments: z
		.array(
			z.object({
				method: z.enum(['CASH', 'CARD', 'QR', 'ACCOUNT'], { message: 'Medio de cobro inválido.' }),
				amount: z.number().finite().nonnegative('Los montos cobrados deben ser >= 0.')
			})
		)
		.min(1, 'Indicá al menos un medio de cobro.'),
	emitInvoice: z.boolean().optional(),
	cardSurchargePercent: z.number().finite().nullable().optional(),
	wholesale: z.boolean().optional(),
	split: z.boolean().optional(),
	cajaNumber: z.number().int().positive().optional(),
	clientRequestId: z.string().uuid().optional(),
	clientId: z.string().uuid('Cliente inválido.').optional()
});

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	// createSale always books into the LOCAL session.
	requireCajaChannel(locals, 'LOCAL');
	const parsed = saleSchema.safeParse(await request.json().catch(() => null));
	if (!parsed.success) {
		return json({ message: parsed.error.issues[0]?.message ?? 'Datos de la venta inválidos.' }, { status: 400 });
	}
	const body = parsed.data;
	const cajaNumber = Number(body.cajaNumber || cookies.get('caja_terminal')) || 1;
	return json(
		await run(() =>
			posService.createSale(locals.user!.id, {
				...body,
				cardSurchargePercent: body.cardSurchargePercent ?? undefined,
				cajaNumber
			})
		)
	);
};
