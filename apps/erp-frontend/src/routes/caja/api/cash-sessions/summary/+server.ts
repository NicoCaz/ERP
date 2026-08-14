import { json } from '@sveltejs/kit';
import { cashSessionService } from '$lib/server/cash-session';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ locals }) => {
	const summary = await cashSessionService.getSessionSummary(locals.user!.id);
	return json(summary ?? null);
};
