import { json, error } from '@sveltejs/kit';
import { posService } from '$lib/server/pos';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	try {
		const sale = await posService.createSale(locals.user!.id, body);
		return json(sale);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
