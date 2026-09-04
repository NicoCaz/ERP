import { resolveLlmConfig } from './llm';

export interface ExtractedReceiptItem {
  rawName: string;
  quantity: number;
  unitCost: number;
}

export interface ExtractedReceiptData {
  reference?: string;
  items: ExtractedReceiptItem[];
}

const VISION_SYSTEM_PROMPT = `Sos un asistente experto en digitalización de comprobantes comerciales (facturas, remitos, recibos, tickets) para una distribuidora de bebidas y alimentos.
Tu tarea es analizar la imagen del comprobante y extraer la información en formato JSON estricto:

1. "reference": Número de factura, remito y/o nombre del proveedor si es legible (ej: "Fac A 0001-0004929 - Quilmes"). Si no hay, dejar cadena vacía.
2. "items": Lista de productos detallados en el comprobante:
   - "rawName": Nombre o descripción del producto exactamente como figura o normalizado (ej: "QUILMES CLASICA 1L", "COCA COLA 2.25L", "SMIRNOFF 700ML").
   - "quantity": Cantidad de unidades (número mayor a 0, entero si es bulto/unidad, ej: 10).
   - "unitCost": Costo unitario neto del producto. Si el comprobante muestra solo precio total y cantidad, calculá unitCost = total / cantidad. Si no es legible o es cero, poné 0.

IMPORTANTE:
- Devolvé ÚNICAMENTE un objeto JSON válido, sin bloques de código ni texto adicional.
- Esquema requerido:
{
  "reference": "...",
  "items": [
    { "rawName": "...", "quantity": 1, "unitCost": 100 }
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

  let rawJsonText = '';

  if (config.provider === 'anthropic' && config.baseUrl.includes('anthropic.com')) {
    const res = await fetch(`${config.baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': config.apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: config.model || 'claude-3-5-sonnet-latest',
        max_tokens: 2000,
        system: VISION_SYSTEM_PROMPT,
        messages: [
          {
            role: 'user',
            content: [
              {
                type: 'image',
                source: {
                  type: 'base64',
                  media_type: mimeType,
                  data: cleanBase64,
                },
              },
              {
                type: 'text',
                text: 'Extraé los productos, cantidades, costos y referencia de este comprobante.',
              },
            ],
          },
        ],
      }),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Error en el proveedor de visión Anthropic (${res.status}): ${errText}`);
    }

    const data = await res.json();
    rawJsonText = data.content?.[0]?.text || '';
  } else {
    // OpenAI o compatible (OpenRouter, Ollama, etc.)
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${config.apiKey}`,
    };

    if (config.provider === 'openrouter') {
      headers['HTTP-Referer'] = 'https://sededebebidas.com.ar';
      headers['X-Title'] = 'Sede de Bebidas ERP';
    }

    const payload = {
      model: config.model.includes('gpt') || config.provider === 'openai' ? config.model : 'gpt-4o-mini',
      messages: [
        { role: 'system', content: VISION_SYSTEM_PROMPT },
        {
          role: 'user',
          content: [
            {
              type: 'text',
              text: 'Extraé los productos, cantidades, costos y referencia de este comprobante comercial.',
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
    };

    const res = await fetch(`${config.baseUrl}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify(payload),
    });

    if (!res.ok) {
      const errText = await res.text().catch(() => '');
      throw new Error(`Error en el servicio de visión (${res.status}): ${errText}`);
    }

    const data = await res.json();
    rawJsonText = data.choices?.[0]?.message?.content || '';
  }

  // Parse JSON response
  try {
    const cleaned = rawJsonText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/```$/i, '')
      .trim();
    const parsed = JSON.parse(cleaned);

    const items: ExtractedReceiptItem[] = Array.isArray(parsed.items)
      ? parsed.items.map((i: any) => ({
          rawName: String(i.rawName || i.name || i.description || '').trim(),
          quantity: Math.max(1, Math.round(Number(i.quantity) || 1)),
          unitCost: Math.max(0, Number(i.unitCost) || Number(i.cost) || Number(i.price) || 0),
        })).filter((i: ExtractedReceiptItem) => i.rawName.length > 0)
      : [];

    return {
      reference: parsed.reference ? String(parsed.reference).trim() : undefined,
      items,
    };
  } catch (err) {
    console.error('Error parseando respuesta JSON de visión:', rawJsonText, err);
    throw new Error('No se pudo procesar la respuesta visual del modelo.');
  }
}
