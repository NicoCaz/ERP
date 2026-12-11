import { json } from '@sveltejs/kit';
import { z } from 'zod';
import { cashSessionService, parseSalesChannel } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import type { RequestHandler } from './$types';

const closingCashSchema = z.number().finite().nonnegative();

export const POST: RequestHandler = async ({ request, locals, cookies }) => {
	const body = await request.json();
	const cajaNumber = Number(body.cajaNumber || cookies.get('caja_terminal')) || 1;
	const closingCash = closingCashSchema.safeParse(body.closingCash);
	if (!closingCash.success) {
		return json({ message: 'Ingresá el efectivo contado: un número mayor o igual a 0.' }, { status: 400 });
	}
	return json(
		await run(() => {
			const channel = parseSalesChannel(body.channel);
			requireCajaChannel(locals, channel);
			return cashSessionService.close(locals.user!.id, { closingCash: closingCash.data, channel, cajaNumber });
		})
	);
};
