import { z } from 'zod';

export const createOrderSchema = z.object({
	clientId: z.string().uuid('Debes seleccionar un cliente'),
	cartJson: z.string().min(10, 'El carrito no puede estar vacío'),
	notes: z.string().optional(),
	paymentMethod: z.enum(['CASH', 'CARD', 'TRANSFER', 'ACCOUNT']).default('CASH'),
	status: z.enum(['PENDING', 'CONFIRMED', 'DELIVERED', 'CANCELLED']).default('CONFIRMED')
});
