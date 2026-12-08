import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const body = await request.json();
	const cajaNumber = Number(body.cajaNumber || cookies.get('caja_terminal')) || 1;
	return json(
		await run(async () => {
			const created = await cashSessionService.createMovement(locals.user!.id, {
				channel: parseSalesChannel(body.channel),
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
