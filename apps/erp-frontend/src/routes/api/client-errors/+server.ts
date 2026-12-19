import { requireAdmin } from '$lib/server/auth';
import { handleClientErrorReport } from '$lib/server/client-errors';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url, locals }) => {
	requireAdmin(locals);
	return handleClientErrorReport(request, url, locals.user!.id, locals.requestId);
};
