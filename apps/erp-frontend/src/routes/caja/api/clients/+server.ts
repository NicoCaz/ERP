import { json } from '@sveltejs/kit';
import { clientService } from '$lib/server/clients';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url }) => {
	const active = url.searchParams.get('active');
	const limit = url.searchParams.get('limit');
	const result = await clientService.findAll({
		active: active === null ? undefined : active === 'true',
		limit: limit ? Number(limit) : undefined
	});
	return json(result);
};
