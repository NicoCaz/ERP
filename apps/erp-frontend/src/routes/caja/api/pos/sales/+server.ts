import { json } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import { parseSalesChannel } from '$lib/server/cash-session';
import { requireCajaChannel } from '$lib/server/auth';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies, locals }) => {
	const cajaNumber = Number(url.searchParams.get('caja') || cookies.get('caja_terminal')) || 1;
	return json(
		await run(() => {
			const channel = parseSalesChannel(url.searchParams.get('channel') || 'LOCAL');
			requireCajaChannel(locals, channel);
			return posService.getSessionSales(channel, undefined, cajaNumber);
		})
	);
};

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	// createSale always books into the LOCAL session.
	requireCajaChannel(locals, 'LOCAL');
	const body = await request.json();
	const cajaNumber = Number(body.cajaNumber || cookies.get('caja_terminal')) || 1;
	return json(await run(() => posService.createSale(locals.user!.id, { ...body, cajaNumber })));
};
