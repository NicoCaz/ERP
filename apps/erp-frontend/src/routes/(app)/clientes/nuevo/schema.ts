import { z } from 'zod';

export const clientSchema = z.object({
	name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres'),
	businessName: z.string().nullish(),
	cuit: z.string().nullish(),
	phone: z.string().nullish(),
	email: z.string().email('Debe ser un email válido').nullish().or(z.literal('')),
	address: z.string().nullish(),
	priceTierId: z.string().uuid('Debes seleccionar una lista de precios válida').optional().or(z.literal(''))
});
