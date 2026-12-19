import { json } from '@sveltejs/kit';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import { debtorService } from '$lib/server/deudores';
import { isPosAction, parseDebtorAction } from '$lib/server/deudores-rules';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = async ({ url, locals }) => {
	requireCajaChannel(locals, 'LOCAL');
	const clientId = url.searchParams.get('clientId');
	if (clientId) return json(await run(() => debtorService.detail(clientId)));
	return json(await run(() => debtorService.list(url.searchParams.get('q') ?? '')));
};

export const POST: RequestHandler = async ({ request, locals }) => {
	requireCajaChannel(locals, 'LOCAL');
	const parsed = parseDebtorAction(await request.json().catch(() => null));
	if (!parsed.ok) return json({ message: parsed.message }, { status: 400 });
	const action = parsed.action;
	if (!isPosAction(action.action)) {
		return json({ message: 'Las correcciones, el estado y la importación se hacen desde administración.' }, { status: 403 });
	}
	if (!action.sessionId || !action.cajaNumber) {
		return json({ message: 'Abrí la caja antes de registrar deudas o envases.' }, { status: 400 });
	}
	const register = { sessionId: action.sessionId, cajaNumber: action.cajaNumber };
	return json(await run(() => debtorService.act(locals.user!.id, action, register)));
};
