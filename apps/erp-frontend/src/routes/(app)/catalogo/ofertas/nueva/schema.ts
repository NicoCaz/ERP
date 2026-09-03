import { z } from 'zod';

export const offerSchema = z
	.object({
		name: z.string().default(''),
		type: z.enum(['QTY_BREAK', 'COMBO']).default('QTY_BREAK'),
		discountType: z.enum(['FIXED', 'PAY_X_GET_Y', 'PERCENTAGE']).default('FIXED'),
		payQuantity: z.coerce.number().optional(),
		discountPercent: z.coerce.number().optional(),
		totalPrice: z.coerce.number().min(0, 'El precio no puede ser negativo').default(0),
		itemsJson: z.string().min(2, 'Agregá al menos un producto a la oferta')
	})
	.superRefine((data, ctx) => {
		if (data.type === 'COMBO' && data.name.trim().length < 3) {
			ctx.addIssue({
				code: 'custom',
				path: ['name'],
				message: 'El nombre debe tener al menos 3 caracteres'
			});
		}
		if (data.discountType === 'PAY_X_GET_Y') {
			if (!data.payQuantity || data.payQuantity < 1) {
				ctx.addIssue({
					code: 'custom',
					path: ['payQuantity'],
					message: 'La cantidad que paga debe ser al menos 1'
				});
			}
		}
		if (data.discountType === 'PERCENTAGE') {
			if (!data.discountPercent || data.discountPercent <= 0 || data.discountPercent > 100) {
				ctx.addIssue({
					code: 'custom',
					path: ['discountPercent'],
					message: 'El descuento debe ser entre 1% y 100%'
				});
			}
		}
	});

export type QtyScaleInput = {
	productId: string;
	quantity: number;
	totalPrice: number;
};

export type PromoItemInput = {
	productId: string;
	buyQuantity: number;
	payQuantity: number;
};

export type ComboItemInput = {
	productId: string;
	quantity: number;
};
