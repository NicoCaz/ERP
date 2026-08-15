import { json, error } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	try {
		const session = await cashSessionService.close(locals.user!.id, {
			closingCash: Number(body.closingCash),
			channel: parseSalesChannel(body.channel),
		});
		return json(session);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
