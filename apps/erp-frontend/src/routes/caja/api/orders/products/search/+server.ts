import { json } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams.get('q') ?? '';
	const results = await orderService.searchProductsForB2B(q);
	return json(results);
};
