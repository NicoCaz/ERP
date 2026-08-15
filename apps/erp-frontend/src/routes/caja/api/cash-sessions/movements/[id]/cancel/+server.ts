import { json, error } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	try {
		const movement = await cashSessionService.cancelMovement(locals.user!.id, params.id);
		return json(movement);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
