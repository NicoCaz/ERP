import { z } from 'zod';

// Campo vacío del form → undefined: el servicio no lo pisa (reemplaza los `|| undefined` de las actions).
const blank = <T extends z.ZodTypeAny>(t: T) => z.preprocess((v) => v || undefined, t.optional());

export const clientSchema = z.object({
	name: z.string().min(2, 'El nombre debe tener al menos 2 caracteres'),
	businessName: blank(z.string()),
	cuit: blank(z.string()),
	phone: blank(z.string()),
	email: blank(z.string().email('Debe ser un email válido')),
	address: blank(z.string()),
	priceTierId: blank(z.string().uuid('Debes seleccionar una lista de precios válida'))
});
