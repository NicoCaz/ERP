import { error, json } from '@sveltejs/kit';
import { z } from 'zod';
import { catalogService } from '$lib/server/catalog';
import type { RequestHandler } from './$types';

const querySchema = z.object({
	sku: z.string().trim().min(1).max(64),
	excludeId: z.string().uuid().optional()
});

export const GET: RequestHandler = async ({ locals, url }) => {
	if (!locals.user) error(401, 'No autenticado');

	const parsed = querySchema.safeParse({
		sku: url.searchParams.get('sku') ?? '',
		excludeId: url.searchParams.get('excludeId') || undefined
	});
	if (!parsed.success) error(400, 'SKU inválido');

	const product = await catalogService.lookupBySku(parsed.data.sku, parsed.data.excludeId);
	if (!product) return json({ product: null });

	return json({
		product: {
			id: product.id,
			name: product.name,
			sku: product.sku,
			isActive: product.isActive
		}
	});
};
