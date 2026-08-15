import { json, error } from '@sveltejs/kit';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { BusinessError } from '$lib/server/catalog';
import { CASH_EMPLOYEES } from '$lib/cash-employees';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	try {
		const channel = parseSalesChannel(url.searchParams.get('channel'));
		const movements = await cashSessionService.listMovements(locals.user!.id, channel);
		return json({ movements, employees: CASH_EMPLOYEES });
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};

export const POST: RequestHandler = async ({ request, locals }) => {
	const body = await request.json();
	try {
		const movement = await cashSessionService.createMovement(locals.user!.id, {
			channel: parseSalesChannel(body.channel),
			type: body.type,
			amount: Number(body.amount),
			description: body.description,
			payee: body.payee,
		});
		return json(movement);
	} catch (err) {
		if (err instanceof BusinessError) error(err.status, err.message);
		throw err;
	}
};
