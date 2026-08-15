import { z } from 'zod';

export const expenseSchema = z.object({
	category: z.enum(['FUEL', 'UTILITIES', 'RENT', 'SALARIES', 'MAINTENANCE', 'SUPPLIERS', 'OTHER']),
	amount: z.number().positive('El monto debe ser mayor a 0'),
	description: z.string().min(3, 'La descripción debe tener al menos 3 caracteres').max(500),
	date: z.string().optional()
});
