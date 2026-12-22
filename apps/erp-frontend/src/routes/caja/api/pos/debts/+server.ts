import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import { cashSessionService } from '$lib/server/cash-session';
import { ledgerService } from '$lib/server/ledger';
import { parseCajaNumber } from '$lib/cash-session-guards';
import type { RequestHandler } from './$types';

const collectSchema = z.object({
	clientId: z.string().uuid('Elegí un cliente válido.'),
	amount: z.number().finite('Ingresá un importe válido.'),
	cajaNumber: z.number().int().min(1).max(4).nullish(),
	sessionId: z.string().uuid('Sesión de caja inválida.'),
	clientRequestId: z.string().uuid('Clave de operación inválida.'),
	// Default: una pestaña abierta con la versión anterior no manda el medio y cobra en efectivo.
	method: z.enum(['CASH', 'QR'], { message: 'Medio de cobro inválido.' }).default('CASH')
});

export const GET: RequestHandler = async ({ url, locals }) => {
	requireCajaChannel(locals, 'LOCAL');
	const q = url.searchParams.get('q') ?? '';
	return json(await run(() => ledgerService.listEligibleDebts(q)));
};

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	requireCajaChannel(locals, 'LOCAL');
	const body = await request.json().catch(() => null);
	if (body === null) return json({ message: 'Pedido inválido.' }, { status: 400 });
	const parsed = collectSchema.safeParse(body);
	if (!parsed.success) {
		return json(
			{ message: parsed.error.issues[0]?.message ?? 'Datos del cobro inválidos.' },
			{ status: 400 }
		);
	}
	const data = parsed.data;
	const cajaNumber = data.cajaNumber ?? parseCajaNumber(cookies.get('caja_terminal'), 'LOCAL') ?? 1;
	return json(
		await run(() =>
			cashSessionService.collectDebt(locals.user!.id, {
				clientId: data.clientId,
				amount: data.amount,
				cajaNumber,
				sessionId: data.sessionId,
				clientRequestId: data.clientRequestId,
				method: data.method
			})
		)
	);
};
