import { error, json, type RequestHandler } from '@sveltejs/kit';
import { inventoryService } from '$lib/server/inventory';
import { requireAdmin } from '$lib/server/auth';

/** Receipt photo on demand: the purchases list ships only `receiptId`, not the base64 image. */
export const GET: RequestHandler = async ({ params, locals }) => {
	requireAdmin(locals);
	const receipt = await inventoryService.getReceipt(params.id!);
	if (!receipt) error(404, 'Comprobante no encontrado.');
	return json(receipt, { headers: { 'Cache-Control': 'private, max-age=300' } });
};
