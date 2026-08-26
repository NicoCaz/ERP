import { z } from 'zod';

export const productStockAdjustSchema = z.object({
	quantity: z.coerce.number().int('Debe ser un número entero'),
	reference: z.string().min(5, 'Indicá un motivo (min. 5 caracteres)').max(500, 'Demasiado largo')
});
