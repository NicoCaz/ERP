import { json, error } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	try {
		const order = await orderService.createOrder(body, locals.user!.id);
		return json(order);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
