import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const cajaNumber = Number(url.searchParams.get('caja') || cookies.get('caja_terminal')) || 1;
	return json(
		(await run(() => {
			const channel = parseSalesChannel(url.searchParams.get('channel'));
			requireCajaChannel(locals, channel);
			return cashSessionService.getSessionSummary(channel, cajaNumber);
		})) ?? null
	);
};
