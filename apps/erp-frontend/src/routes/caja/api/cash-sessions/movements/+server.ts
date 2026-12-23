import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import { parseCajaNumber } from '$lib/cash-session-guards';
import type { RequestHandler } from './$types';

// Amount rules (> 0, exact cents, max) live in the service so every caller shares one message.
const movementSchema = z.object({
	channel: z.enum(['LOCAL', 'DISTRIBUIDORA']),
	type: z.enum(['WITHDRAWAL', 'SUPPLIER', 'SALARY']),
	amount: z.number().finite(),
	description: z.string().max(500).nullish(),
	payee: z.string().max(120).nullish(),
	cajaNumber: z.number().int().min(1).max(4).nullish(),
	sessionId: z.string().uuid().nullish(),
	submitKey: z.string().uuid().nullish()
});

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const body = await request.json().catch(() => null);
	if (body === null) return json({ message: 'Pedido inválido.' }, { status: 400 });
	const parsed = movementSchema.safeParse(body);
	if (!parsed.success) return json({ message: 'Datos del movimiento inválidos.' }, { status: 400 });
	const data = parsed.data;
	const cajaNumber = data.cajaNumber ?? parseCajaNumber(cookies.get('caja_terminal'), 'LOCAL') ?? 1;
	return json(
		await run(async () => {
			const channel = parseSalesChannel(data.channel);
			requireCajaChannel(locals, channel);
			const created = await cashSessionService.createMovement(locals.user!.id, {
				channel,
				type: data.type,
				amount: data.amount,
				description: data.description ?? undefined,
				payee: data.payee ?? undefined,
				cajaNumber,
				sessionId: data.sessionId ?? undefined,
				submitKey: data.submitKey ?? undefined
			});
			return { ...created, registeredBy: locals.user?.username ?? null };
		})
	);
};
