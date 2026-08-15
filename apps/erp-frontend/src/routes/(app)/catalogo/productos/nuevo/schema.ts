import { z } from 'zod';

export const productSchema = z.object({
	// opcional: las lineas agrupadoras (ej. "SKYY SABORIZADOS") no tienen EAN propio
	sku: z.string().min(3, 'El SKU debe tener al menos 3 caracteres').optional().or(z.literal('')),
	name: z.string().min(3, 'El nombre debe tener al menos 3 caracteres'),
	categoryId: z.string().uuid('Debe seleccionar una categoría válida'),
	unitLabel: z.string().min(1, 'Definí la unidad (ej. unidad, caja, kg)').default('unidad'),
	price: z.coerce.number().min(0, 'El precio no puede ser negativo').default(0),
	wholesalePrice: z.coerce.number().min(0, 'El precio no puede ser negativo').optional(),
	imageUrl: z.string().url('Debe ser una URL válida').optional().or(z.literal('')),
	minStock: z.coerce.number().min(0, 'El stock mínimo no puede ser negativo').default(0)
});
