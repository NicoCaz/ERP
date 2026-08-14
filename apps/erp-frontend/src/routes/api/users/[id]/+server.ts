import { json, error } from '@sveltejs/kit';
import { usersService } from '$lib/server/users';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = async ({ request, params }) => {
	const body = await request.json();
	try {
		const user = await usersService.update(params.id, body);
		return json(user);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
