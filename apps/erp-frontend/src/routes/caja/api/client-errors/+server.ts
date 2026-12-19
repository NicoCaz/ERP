import { error } from '@sveltejs/kit';
import { CAJA_ROLES } from '$lib/labels';
import { handleClientErrorReport } from '$lib/server/client-errors';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ request, url, locals }) => {
	if (!locals.user || !CAJA_ROLES.includes(locals.user.role)) error(403, 'Tu usuario no tiene acceso a la caja.');
	return handleClientErrorReport(request, url, locals.user.id, locals.requestId);
};
