import { fail, redirect } from '@sveltejs/kit';
import { setError, superValidate } from 'sveltekit-superforms';
import { zod } from 'sveltekit-superforms/adapters';
import { BusinessError, catalogService } from '$lib/server/catalog';
import { inventoryService } from '$lib/server/inventory';
import type { PageServerLoad, Actions } from './$types';

import { productSchema } from '../nuevo/schema';
import { productStockAdjustSchema } from './schema';

function toIso(value: Date | string | null | undefined): string | null {
	if (!value) return null;
	if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : value.toISOString();
	const parsed = new Date(value);
	return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export const load: PageServerLoad = async ({ params }) => {
	const { id } = params;

	try {
		const product = await catalogService.getProductById(id);
		const categories = await catalogService.getCategories().catch(() => []);
		const priceTiers = await catalogService.getPriceTiers().catch(() => []);

		let defaultTier = priceTiers.find((t) => t.isDefault && t.isActive);
		if (!defaultTier) {
			defaultTier = priceTiers.find((t) => t.isActive);
		}
		const wholesaleTier = priceTiers.find((t) => !t.isDefault && t.isActive);

		// Find current price for each tier
		const defaultPriceItem = product.prices?.find((p) => p.priceTierId === defaultTier?.id);
		const price = defaultPriceItem ? Number(defaultPriceItem.price) : 0;
		const wholesalePriceItem = product.prices?.find((p) => p.priceTierId === wholesaleTier?.id);
		const wholesalePrice = wholesalePriceItem ? Number(wholesalePriceItem.price) : undefined;
		const retailPriceUpdatedAt = toIso(defaultPriceItem?.updatedAt);
		const wholesalePriceUpdatedAt = toIso(wholesalePriceItem?.updatedAt);

		const productData = {
			sku: product.sku,
			name: product.name,
			categoryId: product.categoryId,
			unitLabel: product.unitLabel,
			price,
			wholesalePrice,
			imageUrl: product.imageUrl ?? '',
			minStock: product.minStock ?? 0
		};

		const currentStock = await inventoryService.getStock(id);

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(productData, zod(productSchema), { id: 'product' });
		// @ts-expect-error Zod version mismatch
		const stockForm = await superValidate(
			{ quantity: currentStock, reference: '' },
			zod(productStockAdjustSchema),
			{ id: 'stock' }
		);

		return {
			product,
			categories,
			form,
			stockForm,
			currentStock,
			retailPriceUpdatedAt,
			wholesalePriceUpdatedAt
		};
	} catch (e) {
		console.error("Error loading product details:", e);
		redirect(303, '/catalogo/productos');
	}
};

export const actions: Actions = {
	save: async ({ params, request }) => {
		const { id } = params;

		// @ts-expect-error Zod version mismatch
		const form = await superValidate(request, zod(productSchema), { id: 'product' });

		if (!form.valid) {
			return fail(400, { form, error: "" });
		}

		try {
			const data = form.data as any;
			const { price, wholesalePrice, imageUrl, minStock, ...productData } = data;
			await catalogService.updateProduct(id, {
				...productData,
				imageUrl: imageUrl || undefined,
				minStock
			});

			if (price !== undefined && price !== null && price >= 0) {
				let priceTiers = await catalogService.getPriceTiers().catch(() => []);
				let defaultTier = priceTiers.find((t) => t.isDefault && t.isActive);
				if (!defaultTier) {
					defaultTier = priceTiers.find((t) => t.isActive);
				}
				if (!defaultTier) {
					defaultTier = await catalogService.createPriceTier({ name: 'General', isDefault: true });
				}

				if (defaultTier) {
					await catalogService.setProductPrice(id, {
						priceTierId: defaultTier.id,
						price: Number(price)
					});
				}
			}

			if (wholesalePrice !== undefined && wholesalePrice !== null && wholesalePrice >= 0) {
				const priceTiers2 = await catalogService.getPriceTiers().catch(() => []);
				const wholesaleTier = priceTiers2.find((t) => !t.isDefault && t.isActive);
				if (wholesaleTier) {
					await catalogService.setProductPrice(id, {
						priceTierId: wholesaleTier.id,
						price: Number(wholesalePrice)
					});
				}
			}
		} catch (err: unknown) {
			if (err instanceof BusinessError && err.code === 'DUPLICATE_SKU') {
				setError(form, 'sku', err.message);
				return fail(err.status, { form });
			}
			const message = err instanceof Error ? err.message : 'Error al actualizar el producto';
			return fail(400, { form, error: message });
		}

		redirect(303, '/catalogo/productos');
	},

	toggleActive: async ({ params }) => {
		const { id } = params;

		const product = await catalogService.getProductById(id);
		await catalogService.updateProduct(id, { isActive: !product.isActive });

		redirect(303, `/catalogo/productos/${id}`);
	},

	adjustStock: async ({ params, request, locals }) => {
		const { id } = params;
		const product = await catalogService.getProductById(id);

		// @ts-expect-error Zod version mismatch
		const stockForm = await superValidate(request, zod(productStockAdjustSchema), { id: 'stock' });

		if (!stockForm.valid) {
			return fail(400, { stockForm, stockError: '' });
		}

		if (!product.isStockManaged) {
			return fail(400, {
				stockForm,
				stockError: 'Este producto no maneja stock.'
			});
		}

		const currentStock = await inventoryService.getStock(id);
		const nextStock = stockForm.data.quantity;
		const delta = nextStock - currentStock;

		if (delta === 0) {
			return fail(400, {
				stockForm,
				stockError: 'El stock no cambió. Modificá la cantidad y el motivo.'
			});
		}

		try {
			await inventoryService.adjustStock(
				{
					productId: id,
					quantity: delta,
					reference: stockForm.data.reference.trim()
				},
				locals.user?.id
			);
		} catch (err: unknown) {
			const message = err instanceof Error ? err.message : 'Error al ajustar el stock';
			return fail(400, { stockForm, stockError: message });
		}

		redirect(303, `/catalogo/productos/${id}`);
	}
};
