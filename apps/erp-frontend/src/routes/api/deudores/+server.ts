import { json } from '@sveltejs/kit';
import { run } from '$lib/server/catalog';
import { requireAdmin } from '$lib/server/auth';
import { debtorService } from '$lib/server/deudores';
import { parseDebtorAction } from '$lib/server/deudores-rules';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	requireAdmin(locals);
	const clientId = url.searchParams.get('clientId');
	if (clientId) return json(await run(() => debtorService.detail(clientId)));
	return json(await run(() => debtorService.list(url.searchParams.get('q') ?? '')));
};

/** Administración: sin sesión de caja, nada de lo que registra entra al efectivo. */
export const POST: RequestHandler = async ({ request, locals }) => {
	requireAdmin(locals);
	const parsed = parseDebtorAction(await request.json().catch(() => null));
	if (!parsed.ok) return json({ message: parsed.message }, { status: 400 });
	return json(await run(() => debtorService.act(locals.user!.id, parsed.action)));
};
