/**
 * Matcher para enlazar nombres de productos leídos de comprobantes/fotos
 * con los productos reales existentes en el catálogo del ERP.
 */

export interface MatchCandidate {
  id: string;
  name: string;
  sku?: string | null;
  barcode?: string | null;
}

export interface MatchResult {
  productId: string | null;
  confidence: number;
}

function normalize(str: string): string {
  return str
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Encuentra el producto del catálogo que mejor machea con el texto extraído del recibo.
 */
export function matchProduct(rawName: string, candidates: MatchCandidate[]): MatchResult {
  const normRaw = normalize(rawName);
  if (!normRaw) return { productId: null, confidence: 0 };

  const rawTokens = normRaw.split(' ').filter((t) => t.length >= 2);

  let bestId: string | null = null;
  let bestScore = 0;

  for (const cand of candidates) {
    const normName = normalize(cand.name);
    const normSku = cand.sku ? normalize(cand.sku) : '';
    const normBarcode = cand.barcode ? normalize(cand.barcode) : '';

    // 1. Coincidencia exacta por código o nombre
    if (normRaw === normName || (normSku && normRaw === normSku) || (normBarcode && normRaw === normBarcode)) {
      return { productId: cand.id, confidence: 1.0 };
    }

    // 2. Inclusión total de una cadena en otra
    if (normName.includes(normRaw) || normRaw.includes(normName)) {
      const score = 0.88;
      if (score > bestScore) {
        bestScore = score;
        bestId = cand.id;
      }
      continue;
    }

    // 3. Similitud por tokens (overlap de palabras como marca, sabor, calibre)
    const candTokens = normName.split(' ').filter((t) => t.length >= 2);
    if (candTokens.length === 0 || rawTokens.length === 0) continue;

    let matchedTokenCount = 0;
    for (const rt of rawTokens) {
      if (candTokens.some((ct) => ct === rt || (ct.length > 3 && (ct.includes(rt) || rt.includes(ct))))) {
        matchedTokenCount++;
      }
    }

    // Coeficiente de solapamiento
    const score = (matchedTokenCount * 2) / (rawTokens.length + candTokens.length);
    if (score > bestScore) {
      bestScore = score;
      bestId = cand.id;
    }
  }

  // Umbral de confianza mínimo para auto-asignar (0.50)
  if (bestScore >= 0.5 && bestId) {
    return { productId: bestId, confidence: Math.round(bestScore * 100) / 100 };
  }

  return { productId: null, confidence: Math.round(bestScore * 100) / 100 };
}
