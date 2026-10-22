import { json } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, cookies }) => {
	const channel = (url.searchParams.get('channel') as 'LOCAL' | 'DISTRIBUIDORA') || 'LOCAL';
	const cajaNumber = Number(url.searchParams.get('caja') || cookies.get('caja_terminal')) || 1;
	return json(await run(() => posService.getSessionSales(channel, undefined, cajaNumber)));
};

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const body = await request.json();
	const cajaNumber = Number(body.cajaNumber || cookies.get('caja_terminal')) || 1;
	return json(await run(() => posService.createSale(locals.user!.id, { ...body, cajaNumber })));
};
