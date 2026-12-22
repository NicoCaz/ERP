import { reportHandledError } from '$lib/server/report-error';
import { fail, redirect } from '@sveltejs/kit';
import { z } from 'zod';
import { catalogService } from '$lib/server/catalog';
import { offersService } from '$lib/server/offers';
import { round2 } from '$lib/utils';
import { listPrice } from '../list-price';
import { isPositivePrice, promoAutoName } from '$lib/offer-form';
import type { PageServerLoad, Actions } from './$types';

type QtyScaleInput = { productId: string; quantity: number; totalPrice: number };
type ComboItemInput = { productId: string; quantity: number };

const offerSchema = z
	.object({
		mode: z.enum(['PROMO_PAY_X', 'COMBO', 'QTY_BREAK']),
		name: z.string().default(''),
		comboPriceMode: z.enum(['FIXED', 'PERCENTAGE']).default('FIXED'),
		payQuantity: z.coerce.number().optional(),
		discountPercent: z.coerce.number().optional(),
		totalPrice: z.coerce.number().min(0, 'El precio no puede ser negativo').default(0),
		itemsJson: z.string().min(2, 'Agregá al menos un producto a la oferta')
	})
	.superRefine((data, ctx) => {
		if (data.mode === 'COMBO' && data.name.trim().length < 3) {
			ctx.addIssue({ code: 'custom', path: ['name'], message: 'El nombre debe tener al menos 3 caracteres' });
		}
		if (data.mode === 'PROMO_PAY_X' && (!data.payQuantity || data.payQuantity < 1)) {
			ctx.addIssue({ code: 'custom', path: ['payQuantity'], message: 'La cantidad que paga debe ser al menos 1' });
		}
		if (
			data.mode === 'COMBO' &&
			data.comboPriceMode === 'PERCENTAGE' &&
			(!data.discountPercent || data.discountPercent <= 0 || data.discountPercent > 100)
		) {
			ctx.addIssue({ code: 'custom', path: ['discountPercent'], message: 'El descuento debe ser entre 1% y 100%' });
		}
		if (data.mode === 'COMBO' && data.comboPriceMode === 'FIXED' && !isPositivePrice(data.totalPrice)) {
			ctx.addIssue({ code: 'custom', path: ['totalPrice'], message: 'El precio del combo debe ser mayor a $0' });
		}
	});

export const load: PageServerLoad = async ({ params }) => {
	const [offer, { data: products }] = await Promise.all([
		offersService.getOfferById(params.id).catch((err) => {
			reportHandledError(err);
			redirect(303, '/catalogo/ofertas');
		}),
		catalogService.getProducts({ limit: 10_000 })
	]);
	return { offer, products };
};

export const actions: Actions = {
	save: async ({ request, params }) => {
		const values = Object.fromEntries(await request.formData()) as Record<string, string>;
		const parsed = offerSchema.safeParse(values);
		if (!parsed.success) return fail(400, { errors: parsed.error.flatten().fieldErrors, values });
		const form = parsed.data;

		const { data: products } = await catalogService.getProducts({ limit: 10_000 });
		const findProduct = (id: string) => products.find((p) => p.id === id);

		try {
			if (form.mode === 'PROMO_PAY_X') {
				const items = JSON.parse(form.itemsJson) as ComboItemInput[];
				if (!Array.isArray(items) || items.length === 0) {
					return fail(400, { values, error: 'Seleccioná el producto para la promoción.' });
				}
				const [item] = items;
				const prod = findProduct(item.productId);
				const payQty = form.payQuantity || 1;

				await offersService.updateOffer(params.id, {
					name: form.name.trim() || promoAutoName(item.quantity, payQty, prod?.name ?? 'Producto'),
					type: 'QTY_BREAK',
					discountType: 'PAY_X_GET_Y',
					payQuantity: payQty,
					totalPrice: round2(listPrice(prod) * payQty),
					items: [{ productId: item.productId, quantity: item.quantity }]
				});
			} else if (form.mode === 'QTY_BREAK') {
				const scales = JSON.parse(form.itemsJson) as QtyScaleInput[];
				if (!Array.isArray(scales) || scales.length === 0) {
					return fail(400, { values, error: 'Agregá al menos una escala de cantidad.' });
				}
				const [scale] = scales;
				if (!scale.productId || !Number.isFinite(scale.quantity) || scale.quantity < 1 || !isPositivePrice(scale.totalPrice)) {
					return fail(400, { values, error: 'La escala necesita producto, cantidad ≥ 1 y precio mayor a $0.' });
				}

				await offersService.updateOffer(params.id, {
					name: form.name.trim() || `${findProduct(scale.productId)?.name ?? 'Producto'} x${scale.quantity}`,
					type: 'QTY_BREAK',
					discountType: 'FIXED',
					totalPrice: scale.totalPrice,
					items: [{ productId: scale.productId, quantity: scale.quantity }]
				});
			} else {
				const items = JSON.parse(form.itemsJson) as ComboItemInput[];
				if (!Array.isArray(items) || items.length === 0) {
					return fail(400, { values, error: 'Agregá al menos un producto al combo.' });
				}

				const totalPrice =
					form.comboPriceMode === 'PERCENTAGE' && form.discountPercent
						? round2(
								items.reduce((sum, i) => sum + listPrice(findProduct(i.productId)) * i.quantity, 0) *
									(1 - form.discountPercent / 100)
							)
						: form.totalPrice;

				await offersService.updateOffer(params.id, {
					name: form.name.trim(),
					type: 'COMBO',
					discountType: form.comboPriceMode,
					discountPercent: form.discountPercent,
					totalPrice,
					items
				});
			}
		} catch (err) {
			reportHandledError(err);
			return fail(400, { values, error: err instanceof Error ? err.message : 'Error al guardar la oferta' });
		}

		redirect(303, '/catalogo/ofertas');
	},

	toggleActive: async ({ params }) => {
		const offer = await offersService.getOfferById(params.id);
		await offersService.setOfferActive(params.id, !offer.isActive);
		redirect(303, `/catalogo/ofertas/${params.id}`);
	},

	delete: async ({ params }) => {
		await offersService.deleteOffer(params.id);
		redirect(303, '/catalogo/ofertas');
	}
};
