import { z } from 'zod';

export const clientSchema = z.object({
	name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres'),
	businessName: z.string().optional(),
	cuit: z.string().optional(),
	phone: z.string().optional(),
	email: z.string().email('Debe ser un email válido').optional().or(z.literal('')),
	address: z.string().optional(),
	priceTierId: z.string().uuid('Debes seleccionar una lista de precios válida').optional().or(z.literal('')),
	creditLimit: z.number().min(0, 'El límite no puede ser negativo').default(0),
	unlimitedCredit: z.boolean().default(false)
});
