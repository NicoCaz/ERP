import { json, type RequestHandler } from '@sveltejs/kit';
import { extractReceiptData, VISION_PARSE_ERROR } from '$lib/server/ai/vision';
import { matchProduct } from '$lib/server/inventory/matcher';
import { db, schema } from '$lib/server/db';
import { eq } from 'drizzle-orm';
import { requireAdmin } from '$lib/server/auth';
import { AI_PROVIDER_ERROR } from '$lib/server/ai/llm';
import { reportEvent } from '$lib/server/observability';
import { VISION_MAX_BODY_BYTES, createRateLimiter, readCappedText, validateReceiptImage } from '$lib/ai-guards';

const limiter = createRateLimiter(10);
const SCAN_ERROR = 'Ocurrió un error al analizar la foto del recibo.';

export const POST: RequestHandler = async ({ request, locals }) => {
  requireAdmin(locals);

  if (!limiter.check(locals.user!.id)) {
    return json({ error: 'Demasiados escaneos seguidos. Esperá un minuto.' }, { status: 429 });
  }
  const read = await readCappedText(request, VISION_MAX_BODY_BYTES);
  if (!read.ok) return json({ error: 'La imagen es demasiado grande.' }, { status: 413 });

  let body: { imageBase64?: unknown; mimeType?: unknown } | null = null;
  try {
    body = JSON.parse(read.text);
  } catch {}
  const image = validateReceiptImage(body?.imageBase64, body?.mimeType);
  if (!image.ok) return json({ error: image.error }, { status: 400 });

  try {
    // 1. Extraer datos con el modelo de visión
    const extracted = await extractReceiptData({
      imageBase64: image.base64,
      mimeType: image.mimeType,
      signal: request.signal,
    });

    // 2. Traer productos activos para contrastar con el catálogo
    const products = await db.query.products.findMany({
      where: eq(schema.products.isActive, true),
      columns: { id: true, name: true, sku: true, barcode: true },
    });

    // 3. Machear cada ítem del recibo con el catálogo
    const processedItems = extracted.items.map((item) => ({
      rawName: item.rawName,
      packNote: item.packNote,
      productId: matchProduct(item.rawName, products).productId,
      quantity: item.quantity,
      unitCost: item.unitCost,
    }));

    return json({
      reference: extracted.reference || '',
      receiptTotal: extracted.receiptTotal || null,
      items: processedItems,
    });
  } catch (err) {
    // Provider and parse failures were already reported, sanitized, where they happened.
    const known = err instanceof Error && (err.message === AI_PROVIDER_ERROR || err.message === VISION_PARSE_ERROR);
    if (!known) reportEvent({ level: 'error', source: 'server', event: 'ai_vision_error' });
    return json({ error: known ? (err as Error).message : SCAN_ERROR }, { status: 500 });
  }
};
