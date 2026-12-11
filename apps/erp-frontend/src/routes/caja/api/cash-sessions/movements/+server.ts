import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const body = await request.json();
	const cajaNumber = Number(body.cajaNumber || cookies.get('caja_terminal')) || 1;
	return json(
		await run(async () => {
			const channel = parseSalesChannel(body.channel);
			requireCajaChannel(locals, channel);
			const created = await cashSessionService.createMovement(locals.user!.id, {
				channel,
				type: body.type,
				amount: Number(body.amount),
				description: body.description,
				payee: body.payee,
				cajaNumber
			});
			return { ...created, registeredBy: locals.user?.username ?? null };
		})
	);
};
