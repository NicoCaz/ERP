import { json } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) =>
	json(await run(() => cashSessionService.cancelMovement(locals.user!.id, params.id)));
