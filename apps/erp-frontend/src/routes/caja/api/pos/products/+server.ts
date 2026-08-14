import { json } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const q = url.searchParams.get('q') ?? '';
	const results = await posService.searchProducts(q);
	return json(results);
};
