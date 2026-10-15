import { json } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	const channel = (url.searchParams.get('channel') as 'LOCAL' | 'DISTRIBUIDORA') || 'LOCAL';
	return json(await run(() => posService.getSessionSales(locals.user!.id, channel)));
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	return json(await run(() => posService.createSale(locals.user!.id, body)));
};
