import { error, json, type RequestHandler } from '@sveltejs/kit';
import { catalogService } from '$lib/server/catalog';
import { db, schema } from '$lib/server/db';
import { eq } from 'drizzle-orm';

const ADMIN_ROLES = ['PROPIETARIO', 'ADMIN'];

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) {
    throw error(403, 'No tenés permisos para crear productos.');
  }

  const body = await request.json().catch(() => null);
  if (!body || !body.name || typeof body.name !== 'string') {
    return json({ error: 'El nombre del producto es obligatorio.' }, { status: 400 });
  }

  const name = body.name.trim();
  if (!name) {
    return json({ error: 'El nombre no puede estar vacío.' }, { status: 400 });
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
      unitLabel: body.unitLabel || 'unidad',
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
  } catch (err: any) {
    console.error('Error en quick-create de producto:', err);
    return json(
      { error: err?.message || 'Ocurrió un error al crear el producto.' },
      { status: 400 }
    );
  }
};
