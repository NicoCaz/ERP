import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import { hasExactCents } from '$lib/checkout-guards';
import { MAX_CASH_AMOUNT, parseCajaNumber } from '$lib/cash-session-guards';
import type { RequestHandler } from './$types';

const closeSchema = z.object({
	channel: z.enum(['LOCAL', 'DISTRIBUIDORA']),
	closingCash: z.number().finite().nonnegative().max(MAX_CASH_AMOUNT).refine(hasExactCents),
	cajaNumber: z.number().int().min(1).max(4).nullish(),
	sessionId: z.string().uuid().nullish(),
	expectedCash: z.number().finite().nullish()
});

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const body = await request.json().catch(() => null);
	if (body === null) return json({ message: 'Pedido inválido.' }, { status: 400 });
	const parsed = closeSchema.safeParse(body);
	if (!parsed.success) {
		const closingCashIssue = parsed.error.issues.some((i) => i.path[0] === 'closingCash');
		return json(
			{ message: closingCashIssue ? 'Ingresá el efectivo contado: un número mayor o igual a 0, hasta 2 decimales.' : 'Datos de cierre inválidos.' },
			{ status: 400 }
		);
	}
	const data = parsed.data;
	const cajaNumber = data.cajaNumber ?? parseCajaNumber(cookies.get('caja_terminal'), 'LOCAL') ?? 1;
	return json(
		await run(() => {
			const channel = parseSalesChannel(data.channel);
			requireCajaChannel(locals, channel);
			return cashSessionService.close(locals.user!.id, {
				closingCash: data.closingCash,
				channel,
				cajaNumber,
				sessionId: data.sessionId ?? undefined,
				expectedCash: data.expectedCash ?? undefined
			});
		})
	);
};
