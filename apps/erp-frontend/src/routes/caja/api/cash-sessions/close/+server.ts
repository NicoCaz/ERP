import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	return json(
		await run(() =>
			cashSessionService.close(locals.user!.id, {
				closingCash: Number(body.closingCash),
				channel: parseSalesChannel(body.channel)
			})
		)
	);
};
