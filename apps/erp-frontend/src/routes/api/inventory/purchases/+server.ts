import { json, type RequestHandler } from '@sveltejs/kit';
import { inventoryService } from '$lib/server/inventory';
import { requireAdmin } from '$lib/server/auth';
import { BusinessError } from '$lib/server/catalog';
import { hasExactCents, isUuid } from '$lib/checkout-guards';

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  const body = await request.json().catch(() => null);
  if (!body) {
    return json({ error: 'Cuerpo de la petición inválido.' }, { status: 400 });
  }

  const { items, reference, receiptImageBase64 } = body;
  if (!Array.isArray(items) || items.length === 0) {
    return json({ error: 'Debe ingresar al menos un producto a la compra.' }, { status: 400 });
  }

  for (const item of items) {
    if (typeof item?.productId !== 'string' || !isUuid(item.productId)) {
      return json({ error: 'Todos los productos deben estar vinculados al catálogo.' }, { status: 400 });
    }
    const qty = Number(item.quantity);
    if (isNaN(qty) || qty <= 0 || !Number.isInteger(qty)) {
      return json({ error: 'La cantidad debe ser un número entero mayor a cero.' }, { status: 400 });
    }
    const cost = Number(item.unitCost);
    if (isNaN(cost) || cost < 0) {
      return json({ error: 'El costo unitario no puede ser negativo.' }, { status: 400 });
    }
    if (!hasExactCents(cost)) {
      return json({ error: 'El costo unitario admite hasta 2 decimales.' }, { status: 400 });
    }
  }

  try {
    await inventoryService.purchaseStock(
      {
        reference: reference ? String(reference).trim() : undefined,
        receiptImageBase64: receiptImageBase64 ? String(receiptImageBase64) : undefined,
        items: items.map((i) => ({
          productId: i.productId,
          quantity: Number(i.quantity),
          unitCost: Number(i.unitCost),
        })),
      },
      locals.user!.id
    );

    return json({ success: true });
  } catch (err) {
    if (err instanceof BusinessError) {
      return json({ error: err.message, code: err.code }, { status: err.status });
    }
    console.error('Error registrando compra:', err);
    return json({ error: 'Error al guardar la compra en inventario.' }, { status: 500 });
  }
};
