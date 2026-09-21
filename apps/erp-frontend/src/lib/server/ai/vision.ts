import { resolveLlmConfig } from './llm';

export interface ExtractedReceiptItem {
  rawName: string;
  packNote?: string;
  quantity: number;
  unitCost: number;
  lineTotal?: number;
}

export interface ExtractedReceiptData {
  reference?: string;
  receiptTotal?: number;
  items: ExtractedReceiptItem[];
}

const VISION_SYSTEM_PROMPT = `Sos un auditor contable experto en digitalización de comprobantes comerciales (facturas A/B/C, remitos, tickets) para una distribuidora de bebidas y alimentos.
Tu misión es extraer con exactitud matemática TODOS los productos facturados, sus cantidades en unidades y sus costos unitarios finales.

ESTRUCTURA DE COLUMNAS DE LA FACTURA:
- "Cant." o "Cantidad": Cantidad de bultos/cajas facturadas (ej: 1, 4).
- "Unidad": Presentación del bulto (ej: "CAJA X 6", "CAJA X 20").
- "Artículo": Código numérico.
- "Descripción": NOMBRE DEL PRODUCTO (ej: "CALLIA CRIOLLA 6X750ML", "CHOCOLATE BONAFIDE C/MANI 20X30GR", "ESPERADO DE CALLIA MALBEC 6X750ML"). NUNCA uses la columna "Unidad" como nombre del producto.
- "Pu": Precio unitario de lista.
- "Dcto.": Descuento o bonificación.
- "Total": IMPORTE FINAL FACTURADO DEL RENGLÓN (la última columna numérica a la derecha).

REGLAS DE ORO OBLIGATORIAS:

1. NOMBRE DEL PRODUCTO ("rawName"):
   - Toma SIEMPRE el texto de la columna "Descripción".
   - NUNCA pongas "CAJA X 6" o el tipo de bulto como nombre del producto.

2. BULTOS Y CANTIDAD TOTAL DE UNIDADES ("totalUnits"):
   - Multiplicá la cantidad de bultos ("Cant.") por las unidades que contiene cada bulto ("Unidad"):
     * Ej: Cant 1, Unidad "CAJA X 6" -> totalUnits = 6 (1 * 6).
     * Ej: Cant 1, Unidad "CAJA X 20" -> totalUnits = 20 (1 * 20).
     * Ej: Cant 4, Unidad "CAJA X 6" -> totalUnits = 24 (4 * 6).
     * Ej: Si se compra por unidad suelta (sin bulto), totalUnits es la cantidad indicada.
   - En "packNote" escribí el desglose (ej: "1 caja x 6 un", "4 cajas x 6 un").

3. PRECIO FINAL DEL RENGLÓN ("lineTotal") Y COSTO UNITARIO ("unitCost"):
   - Tomá SIEMPRE el importe de la columna "Total" de esa fila (la última columna a la derecha).
   - unitCost = lineTotal / totalUnits (redondeado a 2 decimales).
     * Ej: Renglón 1: lineTotal = 19284.98, totalUnits = 6 -> unitCost = 3214.16.
     * Ej: Renglón 2: lineTotal = 11032.60, totalUnits = 20 -> unitCost = 551.63.
     * Ej: Renglón 3: lineTotal = 85119.92, totalUnits = 24 -> unitCost = 3546.66.

4. TOTAL GENERAL DEL COMPROBANTE ("receiptTotal"):
   - Extraé el importe total final impreso al pie de la factura (campo "Importe Total", "TOTAL", o "TOTAL A PAGAR", ej: 115437.50).
   - Verificación: La suma de los "lineTotal" de todos los ítems debe ser idéntica o aproximar este "receiptTotal".

FORMATO JSON REQUERIDO:
{
  "reference": "N° Factura - Proveedor",
  "receiptTotal": 115437.50,
  "items": [
    {
      "rawName": "CALLIA CRIOLLA 6X750ML",
      "packNote": "1 caja x 6 un",
      "totalUnits": 6,
      "lineTotal": 19284.98,
      "unitCost": 3214.16
    }
  ]
}`;

export async function extractReceiptData(args: {
  imageBase64: string;
  mimeType?: string;
}): Promise<ExtractedReceiptData> {
  const config = resolveLlmConfig();
  if (!config) {
    throw new Error(
      'No se ha configurado ninguna clave de IA (OPENAI_API_KEY u OPENROUTER_API_KEY en .env).'
    );
  }

  const mimeType = args.mimeType || 'image/jpeg';
  const cleanBase64 = args.imageBase64.replace(/^data:image\/[a-zA-Z]+;base64,/, '');

  const res = await fetch(`${config.baseUrl}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
      'HTTP-Referer': 'https://sededebebidas.com.ar',
      'X-Title': 'Sede de Bebidas ERP',
    },
    body: JSON.stringify({
      model: config.model,
      max_tokens: 4000,
      messages: [
        { role: 'system', content: VISION_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Extraé con precisión todos los renglones facturados. Usá la columna "Descripción" como rawName, multiplicá Cant por Unidad para totalUnits, y tomá la columna "Total" dividida por totalUnits para unitCost. Extraé también el receiptTotal al pie.',
            },
            {
              type: 'image_url',
              image_url: {
                url: `data:${mimeType};base64,${cleanBase64}`,
                detail: 'high',
              },
            },
          ],
        },
      ],
      response_format: { type: 'json_object' },
    }),
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Error en el servicio de visión (${res.status}): ${errText}`);
  }

  const rawJsonText: string = (await res.json()).choices?.[0]?.message?.content || '';

  try {
    const cleaned = rawJsonText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);

    const items: ExtractedReceiptItem[] = Array.isArray(parsed.items)
      ? parsed.items.map((i: any) => {
          const rawName = String(i.rawName || i.name || i.description || '').trim();
          const packNote = i.packNote ? String(i.packNote).trim() : undefined;
          const totalUnits = Math.max(1, Math.round(Number(i.totalUnits) || Number(i.quantity) || 1));
          let lineTotal = Number(i.lineTotal) || Number(i.total) || 0;
          let unitCost = Number(i.unitCost) || Number(i.cost) || 0;

          // Regla: Tomar siempre el precio final y dividir por unidades
          if (lineTotal > 0 && totalUnits > 0) {
            unitCost = Math.round((lineTotal / totalUnits) * 100) / 100;
          } else if (unitCost > 0 && lineTotal <= 0) {
            lineTotal = Math.round(unitCost * totalUnits * 100) / 100;
          }

          return {
            rawName,
            packNote,
            quantity: totalUnits,
            unitCost: Math.max(0, unitCost),
            lineTotal: Math.max(0, lineTotal),
          };
        }).filter((i: ExtractedReceiptItem) => i.rawName.length > 0)
      : [];

    const receiptTotal = Number(parsed.receiptTotal) || Number(parsed.total) || undefined;

    return {
      reference: parsed.reference ? String(parsed.reference).trim() : undefined,
      receiptTotal: receiptTotal && receiptTotal > 0 ? receiptTotal : undefined,
      items,
    };
  } catch (err) {
    console.error('Error parseando respuesta JSON de visión:', rawJsonText, err);
    throw new Error('No se pudo procesar la respuesta visual del modelo.');
  }
}
