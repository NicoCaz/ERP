import { reportHandledError } from '$lib/server/report-error';
import { fail } from '@sveltejs/kit';
import { inventoryService } from '$lib/server/inventory';
import { BusinessError, findProductIds } from '$lib/server/catalog';
import { isUuid } from '$lib/checkout-guards';
import { listParams } from '$lib/list-params';
import { countProgress, countQueue, parseCount, type CountView } from '$lib/stock-count';
import type { Actions, PageServerLoad } from './$types';

const PAGE_SIZE = 30;

export const load: PageServerLoad = async ({ url }) => {
	const { q } = listParams(url);
	const view: CountView = url.searchParams.get('ver') === 'todos' ? 'todos' : 'pendientes';
	const rows = (await inventoryService.getRestockSuggestions()).map((r) => ({
		id: r.id,
		name: r.name,
		unitLabel: r.unitLabel,
		stock: r.counted ? r.stock : null,
		sales: r.sales,
		soldAtZero: r.soldAtZero
	}));

	// A search looks at every product: someone holding a bottle must always find it.
	const ids = q ? new Set(await findProductIds(q)) : null;
	const queue = countQueue(ids ? rows.filter((r) => ids.has(r.id)) : rows, ids ? 'todos' : view);
	return { items: queue.slice(0, PAGE_SIZE), total: queue.length, view, progress: countProgress(rows) };
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const form = await request.formData();
		const productId = String(form.get('productId') ?? '');
		const quantity = parseCount(form.get('quantity'));
		if (!isUuid(productId)) return fail(400, { productId, error: 'Producto inválido.' });
		if (quantity === null) return fail(400, { productId, error: 'Escribí cuántas unidades hay (0 si no queda ninguna).' });

		try {
			await inventoryService.adjustStock(
				{ productId, targetQuantity: quantity, reference: 'Conteo de stock', allowNoChange: true },
				locals.user?.id
			);
		} catch (err) {
			reportHandledError(err);
			return fail(400, {
				productId,
				error: err instanceof BusinessError ? err.message : 'No se pudo guardar. Probá de nuevo.'
			});
		}
		return { productId, quantity };
	}
};
