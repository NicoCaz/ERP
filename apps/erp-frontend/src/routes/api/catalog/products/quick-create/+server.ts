import { reportHandledError, userMessage } from '$lib/server/report-error';
import { json, type RequestHandler } from '@sveltejs/kit';
import { catalogService } from '$lib/server/catalog';
import { db, schema } from '$lib/server/db';
import { eq } from 'drizzle-orm';
import { requireAdmin } from '$lib/server/auth';

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  const body = await request.json().catch(() => null);
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  if (!name) {
    return json({ error: 'El nombre del producto es obligatorio.' }, { status: 400 });
  }

  let categoryId = body.categoryId;
  if (!categoryId) {
    // Si no se especificó categoría, buscar la primera categoría activa
    const defaultCat = await db.query.categories.findFirst({
      where: eq(schema.categories.isActive, true),
    });
    if (!defaultCat) {
      return json({ error: 'No hay categorías configuradas en el sistema.' }, { status: 400 });
    }
    categoryId = defaultCat.id;
  }

  try {
    const product = await catalogService.createProduct({
      name,
      categoryId,
      sku: body.sku ? String(body.sku).trim() : undefined,
      unitLabel: 'unidad',
      minStock: 0,
    });

    return json({
      product: {
        id: product.id,
        name: product.name,
        sku: product.sku,
        categoryId: product.categoryId,
      },
    });
  } catch (err) {
    reportHandledError(err);
    return json(
      { error: userMessage(err, 'Ocurrió un error al crear el producto.') },
      { status: 400 }
    );
  }
};
