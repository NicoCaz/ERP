import { z } from 'zod';

export const adjustStockSchema = z.object({
	productId: z.string().uuid('Debes seleccionar un producto'),
	quantity: z.number().int('Debe ser un número entero').refine(val => val !== 0, 'La cantidad no puede ser cero'),
	reference: z.string().min(5, 'Indicá un motivo (min. 5 caracteres)').max(500, 'Demasiado largo'),
	avgCost: z.coerce.number().min(0, 'El costo no puede ser negativo').optional()
});
