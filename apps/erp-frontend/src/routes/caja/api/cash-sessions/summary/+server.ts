import { json } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const channel = parseSalesChannel(url.searchParams.get('channel'));
	const cajaNumber = Number(url.searchParams.get('caja') || cookies.get('caja_terminal')) || 1;
	return json((await run(() => cashSessionService.getSessionSummary(channel, cajaNumber))) ?? null);
};
