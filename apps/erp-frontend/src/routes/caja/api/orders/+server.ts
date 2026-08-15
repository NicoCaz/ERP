import { json, error } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import { BusinessError } from '$lib/server/catalog';
import { cashSessionService, NoCashSessionOpenError } from '$lib/server/cash-session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	try {
		const session = await cashSessionService.getActive(locals.user!.id, 'DISTRIBUIDORA');
		if (!session) throw NoCashSessionOpenError();
		const order = await orderService.createOrder(
			{
				...body,
				channel: 'DISTRIBUIDORA',
				cashSessionId: session.id
			},
			locals.user!.id
		);
		return json(order);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
