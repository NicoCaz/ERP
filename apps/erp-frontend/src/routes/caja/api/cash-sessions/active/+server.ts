import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	try {
		const channel = parseSalesChannel(url.searchParams.get('channel'));
		const session = await cashSessionService.getActive(locals.user!.id, channel);
		return json(session ?? null);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
