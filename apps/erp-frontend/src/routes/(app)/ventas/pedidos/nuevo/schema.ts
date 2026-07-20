import { z } from 'zod';

export const createOrderSchema = z.object({
	clientId: z.string().uuid('Debes seleccionar un cliente'),
	cartJson: z.string().min(10, 'El carrito no puede estar vacío'),
	notes: z.string().optional()
});
