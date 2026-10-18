import { error, json } from '@sveltejs/kit';
import { ackPriceSign, countPendingPriceSigns, listPriceSigns } from '$lib/server/price-signs';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	if (url.searchParams.has('count')) return json({ n: await countPendingPriceSigns() });
	return json(await listPriceSigns());
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json().catch(() => null);
	const id = body && typeof body === 'object' && 'id' in body ? body.id : null;
	if (typeof id !== 'string') error(400, 'Falta el id');
	await ackPriceSign(id, locals.user?.id);
	return json(await listPriceSigns());
};
