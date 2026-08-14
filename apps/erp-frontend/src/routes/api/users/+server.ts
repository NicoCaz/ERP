import { json, error } from '@sveltejs/kit';
import { usersService } from '$lib/server/users';
import { BusinessError } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request }) => {
	const body = await request.json();
	try {
		const user = await usersService.create(body);
		return json(user, { status: 201 });
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
