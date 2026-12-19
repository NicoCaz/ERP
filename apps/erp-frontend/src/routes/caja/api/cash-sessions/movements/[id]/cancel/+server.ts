import { error, json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { cashSessionService } from '$lib/server/cash-session';
import { run } from '$lib/server/catalog';
import { requireCajaChannel } from '$lib/server/auth';
import { db, schema } from '$lib/server/db';
import { isUuid } from '$lib/checkout-guards';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, locals }) => {
	if (!isUuid(params.id)) error(404, 'Movimiento de caja no encontrado');
	// Channel check before cancelling: the movement id alone does not say which caja it belongs to.
	const [row] = await db
		.select({ channel: schema.cashSessions.channel })
		.from(schema.cashMovements)
		.innerJoin(schema.cashSessions, eq(schema.cashSessions.id, schema.cashMovements.cashSessionId))
		.where(eq(schema.cashMovements.id, params.id))
		.limit(1);
	if (row) requireCajaChannel(locals, row.channel);
	return json(await run(() => cashSessionService.cancelMovement(locals.user!.id, params.id)));
};
