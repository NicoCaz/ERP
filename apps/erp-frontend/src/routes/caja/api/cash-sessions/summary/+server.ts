import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) =>
	json(
		(await run(() =>
			cashSessionService.getSessionSummary(locals.user!.id, parseSalesChannel(url.searchParams.get('channel')))
		)) ?? null
	);
