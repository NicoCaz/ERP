import { json, error } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	try {
		const channel = parseSalesChannel(url.searchParams.get('channel'));
		const summary = await cashSessionService.getSessionSummary(locals.user!.id, channel);
		return json(summary ?? null);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
