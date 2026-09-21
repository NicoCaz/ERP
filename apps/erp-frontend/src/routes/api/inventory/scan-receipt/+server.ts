import { error, json, type RequestHandler } from '@sveltejs/kit';
import { extractReceiptData } from '$lib/server/ai/vision';
import { matchProduct } from '$lib/server/inventory/matcher';
import { db, schema } from '$lib/server/db';
import { eq } from 'drizzle-orm';

const ADMIN_ROLES = ['PROPIETARIO', 'ADMIN'];

export const POST: RequestHandler = async ({ request, locals }) => {
  if (!locals.user || !ADMIN_ROLES.includes(locals.user.role)) {
    throw error(403, 'No tenés permisos para realizar escaneo de comprobantes.');
  }

  const body = await request.json().catch(() => null);
  if (!body || !body.imageBase64) {
    return json({ error: 'Se requiere la imagen en base64 para escanear.' }, { status: 400 });
  }

  try {
    // 1. Extraer datos con el modelo de visión
    const extracted = await extractReceiptData({
      imageBase64: body.imageBase64,
      mimeType: body.mimeType || 'image/jpeg',
    });

    // 2. Traer productos activos para contrastar con inventario (stock y WAC actual)
    const products = await db.query.products.findMany({
      where: eq(schema.products.isActive, true),
      columns: {
        id: true,
        name: true,
        sku: true,
        barcode: true,
      },
      with: {
        inventory: {
          columns: {
            quantity: true,
            avgCost: true,
          },
        },
      },
    });

    // 3. Machear cada ítem del recibo con el catálogo
    const processedItems = extracted.items.map((item) => {
      const match = matchProduct(item.rawName, products);
      const matchedProd = match.productId ? products.find((p) => p.id === match.productId) : null;
      return {
        rawName: item.rawName,
        packNote: item.packNote,
        productId: match.productId,
        currentStock: matchedProd?.inventory?.quantity ?? 0,
        currentAvgCost: Number(matchedProd?.inventory?.avgCost ?? 0),
        quantity: item.quantity,
        unitCost: item.unitCost,
        lineTotal: item.lineTotal,
        matched: match.productId !== null,
        confidence: match.confidence,
      };
    });

    return json({
      reference: extracted.reference || '',
      receiptTotal: extracted.receiptTotal || null,
      items: processedItems,
    });
  } catch (err: any) {
    console.error('Error procesando recibo con IA:', err);
    return json(
      { error: err?.message || 'Ocurrió un error al analizar la foto del recibo.' },
      { status: 500 }
    );
  }
};
