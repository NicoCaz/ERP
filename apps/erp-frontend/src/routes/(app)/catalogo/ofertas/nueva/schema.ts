import { z } from 'zod';

export const offerSchema = z.object({
	name: z.string().min(3, 'El nombre debe tener al menos 3 caracteres'),
	type: z.enum(['QTY_BREAK', 'COMBO']).default('QTY_BREAK'),
	totalPrice: z.coerce.number().min(0, 'El precio no puede ser negativo'),
	itemsJson: z.string().min(2, 'Agregá al menos un producto a la oferta')
});
