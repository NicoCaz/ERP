import { fail, redirect } from '@sveltejs/kit';
import { catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad, Actions } from './$types';

export const load: PageServerLoad = async () => {
	// Selector de producto: necesita el catalogo completo, no la primera pagina.
	const { data: products } = await catalogService
		.getProducts({ limit: 10_000 })
		.catch(() => ({ data: [] }));

	const categories = await catalogService.getCategories().catch(() => []);

	return {
		products,
		categories
	};
};

export const actions: Actions = {
	default: async ({ request, locals }) => {
		const data = await request.formData();
		const reference = data.get('reference')?.toString();
		const itemsJson = data.get('items')?.toString() || '[]';

		let items: any[] = [];
		try {
			items = JSON.parse(itemsJson);
		} catch (e) {
			return fail(400, { error: 'Formato de productos inválido.' });
		}

		if (!Array.isArray(items) || items.length === 0) {
			return fail(400, { error: 'Debe ingresar al menos un producto a la compra.' });
		}

		for (const item of items) {
			if (!item.productId) {
				return fail(400, { error: 'Debe seleccionar un producto en todas las filas.' });
			}
			const qty = Number(item.quantity);
			if (isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
				return fail(400, { error: 'La cantidad debe ser un número entero mayor a cero.' });
			}
			const cost = Number(item.unitCost);
			if (isNaN(cost) || cost < 0) {
				return fail(400, { error: 'El costo unitario no puede ser menor a cero.' });
			}
		}

		try {
			const purchaseData = {
				reference: reference || undefined,
				items: items.map((item) => ({
					productId: item.productId,
					quantity: Number(item.quantity),
					unitCost: Number(item.unitCost)
				}))
			};

			await inventoryService.purchaseStock(purchaseData, locals.user?.id);
		} catch (err: any) {
			console.error('Error recording purchase:', err);
			return fail(400, {
				error: err.message || 'Ocurrió un error al registrar la compra de mercadería.'
			});
		}

		redirect(303, '/inventario');
	}
};
