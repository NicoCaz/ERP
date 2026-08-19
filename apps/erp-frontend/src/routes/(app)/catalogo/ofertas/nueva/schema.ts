import { z } from 'zod';

export const offerSchema = z
	.object({
		name: z.string().default(''),
		type: z.enum(['QTY_BREAK', 'COMBO']).default('QTY_BREAK'),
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
	});

export type QtyScaleInput = {
	productId: string;
	quantity: number;
	totalPrice: number;
};

export type ComboItemInput = {
	productId: string;
	quantity: number;
};
