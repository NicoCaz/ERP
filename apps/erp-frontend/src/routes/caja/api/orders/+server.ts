import { json } from '@sveltejs/kit';
import { orderService } from '$lib/server/orders';
import { run } from '$lib/server/catalog';
import { cashSessionService, NoCashSessionOpenError } from '$lib/server/cash-session';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	return json(
		await run(async () => {
			const session = await cashSessionService.getActive(locals.user!.id, 'DISTRIBUIDORA');
			if (!session) throw NoCashSessionOpenError();
			return orderService.createOrder(
				{ ...body, channel: 'DISTRIBUIDORA', cashSessionId: session.id },
				locals.user!.id
			);
		})
	);
};
