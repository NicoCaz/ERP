import { round2 } from './utils.ts';
// Aplicación automática de ofertas sobre el carrito del POS.
//
// El carrito es la fuente de verdad y guarda SIEMPRE el precio de lista.
// Esta función deriva las líneas facturables: por cada repetición completa de una
// oferta genera sus líneas a precio de oferta, y lo que sobra queda a precio base.
// Nada acá muta el carrito.

export type OfferItemLike = {
  productId: string;
  quantity: number;
};

export type OfferLike = {
  id: string;
  name: string;
  type?: 'QTY_BREAK' | 'COMBO' | string;
  discountType: 'FIXED' | 'PAY_X_GET_Y' | 'PERCENTAGE' | string;
  totalPrice: string | number;
  payQuantity?: number | null;
  discountPercent?: string | number | null;
  paymentMethods?: string[];
  items: OfferItemLike[];
};

export type CartLineLike = {
  product: { id: string } | null;
  quantity: number;
  description: string;
  unitPrice: number;
};

export type PricedLine = {
  productId: string | null;
  quantity: number;
  description: string;
  unitPrice: number;
  offerName?: string;
};

export type AppliedOffer = {
  offerId: string;
  name: string;
  times: number;
  discount: number;
};

/** Precio de lista de `times` repeticiones de la oferta. */
function normalTotal(offer: OfferLike, basePrice: (productId: string) => number, times = 1): number {
  return offer.items.reduce((sum, oi) => sum + basePrice(oi.productId) * oi.quantity * times, 0);
}

/** Precio de oferta para UNA repetición, dados los precios base del carrito. */
export function offerUnitTargetPrice(offer: OfferLike, basePrice: (productId: string) => number): number {
  if (offer.discountType === 'PAY_X_GET_Y' && offer.payQuantity) {
    const first = offer.items[0];
    if (first) return round2(Number(offer.payQuantity) * basePrice(first.productId));
  }
  if (offer.discountType === 'PERCENTAGE' && offer.discountPercent) {
    return round2(normalTotal(offer, basePrice) * (1 - Number(offer.discountPercent) / 100));
  }
  return Number(offer.totalPrice);
}

export type PricedProduct = {
  prices?: Array<{ price: string | number; priceTier?: { isDefault?: boolean; name?: string } | null }>;
} | null | undefined;

/** Precio de lista de un producto: el de la lista por defecto, o el primero cargado. */
export function listPrice(product: PricedProduct): number {
  const prices = product?.prices ?? [];
  return Number((prices.find((p) => p.priceTier?.isDefault) ?? prices[0])?.price ?? 0);
}

/** Precio efectivo de una oferta (para mostrar en catálogo o buscador de caja). */
export function effectiveOfferPrice(offer: any): number {
  return offerUnitTargetPrice(offer, (id) => {
    const it = offer.items?.find((i: any) => (i.productId ?? i.product?.id) === id);
    return listPrice(it?.product);
  });
}

/** Stock máximo de combos/ofertas que se pueden armar según el inventario de sus productos. */
export function offerAvailableStock(offer: any): number | null {
  if (!offer.items || offer.items.length === 0) return null;
  let minCombos: number | null = null;
  for (const item of offer.items) {
    const qtyRequired = item.quantity;
    if (!qtyRequired || qtyRequired <= 0) continue;
    const stock = item.product?.inventory?.quantity;
    if (stock == null) continue;
    const possible = Math.floor(stock / qtyRequired);
    if (minCombos === null || possible < minCombos) {
      minCombos = possible;
    }
  }
  return minCombos;
}

/**
 * Reparte el carrito entre ofertas y precio de lista.
 * Greedy: aplica primero la oferta que más plata le ahorra al cliente por repetición.
 * ponytail: greedy, no óptimo global. Con 2-3 ofertas solapadas alcanza; si algún día
 * hay decenas que compiten por el mismo producto, esto pide un solver.
 */
export function applyOffersToCart(
  cart: CartLineLike[],
  offers: OfferLike[],
  paymentMethod: string | string[] = 'CASH',
): { lines: PricedLine[]; applied: AppliedOffer[]; total: number } {
  // Cantidad disponible y precio base por producto (el carrito manda: si el cajero
  // editó el precio, la oferta se calcula sobre lo que él puso).
  const available = new Map<string, number>();
  const priceOf = new Map<string, number>();
  for (const line of cart) {
    if (!line.product) continue;
    available.set(line.product.id, (available.get(line.product.id) ?? 0) + line.quantity);
    priceOf.set(line.product.id, line.unitPrice);
  }
  const basePrice = (productId: string) => priceOf.get(productId) ?? 0;

  const applied: AppliedOffer[] = [];
  const offerLines: PricedLine[] = [];

  // ponytail: por defecto las ofertas solo aplican en CASH; si la oferta trae
  // paymentMethods, tiene que admitir TODOS los medios activos en el cobro.
  const requiredMethods = Array.isArray(paymentMethod)
    ? paymentMethod.length > 0
      ? paymentMethod
      : ['CASH']
    : paymentMethod === 'SPLIT'
      ? ['CASH', 'CARD']
      : [paymentMethod];

  const candidates = offers.filter((o) => {
    if (!o.items || o.items.length === 0) return false;
    const allowed = o.paymentMethods && o.paymentMethods.length > 0 ? o.paymentMethods : ['CASH'];
    return requiredMethods.every((m) => allowed.includes(m));
  });
  // Un pase por oferta, ordenadas por ahorro unitario descendente.
  const ranked = candidates
    .map((offer) => {
      const itemsCount = offer.items.reduce((sum, oi) => sum + oi.quantity, 0) || 1;
      const saving = normalTotal(offer, basePrice) - offerUnitTargetPrice(offer, basePrice);
      return {
        offer,
        saving,
        unitSaving: saving / itemsCount,
      };
    })
    .filter((c) => c.saving > 0)
    .sort((a, b) => b.unitSaving - a.unitSaving);

  for (const { offer } of ranked) {
    const isQtyBreak =
      offer.type === 'QTY_BREAK' &&
      offer.discountType !== 'PAY_X_GET_Y' &&
      offer.items.length === 1;

    if (isQtyBreak) {
      const oi = offer.items[0];
      const avail = available.get(oi.productId) ?? 0;
      if (avail < oi.quantity) continue;

      // Escala por volumen: a partir del umbral, aplica el precio unitario de oferta a TODAS las unidades (no solo a múltiplos).
      const unitTarget = round2(offerUnitTargetPrice(offer, basePrice) / oi.quantity);
      const target = round2(unitTarget * avail);
      const normal = round2(basePrice(oi.productId) * avail);

      offerLines.push({
        productId: oi.productId,
        quantity: avail,
        description: `${descriptionFor(cart, oi.productId)} (oferta: ${offer.name})`,
        unitPrice: unitTarget,
        offerName: offer.name,
      });
      available.set(oi.productId, 0);
      applied.push({ offerId: offer.id, name: offer.name, times: avail, discount: round2(normal - target) });
      continue;
    }

    const times = Math.min(
      ...offer.items.map((oi) =>
        oi.quantity > 0 ? Math.floor((available.get(oi.productId) ?? 0) / oi.quantity) : 0,
      ),
    );
    if (!Number.isFinite(times) || times < 1) continue;

    const target = round2(offerUnitTargetPrice(offer, basePrice) * times);
    const normal = normalTotal(offer, basePrice, times);

    // Reparto proporcional del precio de oferta entre las líneas; la última absorbe el redondeo.
    let assigned = 0;
    offer.items.forEach((oi, idx) => {
      const qty = oi.quantity * times;
      const isLast = idx === offer.items.length - 1;
      const share = isLast
        ? round2(target - assigned)
        : normal > 0
          ? round2((basePrice(oi.productId) * qty / normal) * target)
          : 0;
      assigned = round2(assigned + share);

      offerLines.push({
        productId: oi.productId,
        quantity: qty,
        description: `${descriptionFor(cart, oi.productId)} (oferta: ${offer.name})`,
        unitPrice: round2(share / qty),
        offerName: offer.name,
      });
      available.set(oi.productId, (available.get(oi.productId) ?? 0) - qty);
    });

    applied.push({ offerId: offer.id, name: offer.name, times, discount: round2(normal - target) });
  }

  // Lo que sobró, a precio de lista, respetando el orden original del carrito.
  const rest: PricedLine[] = [];
  for (const line of cart) {
    if (!line.product) {
      rest.push({ productId: null, quantity: line.quantity, description: line.description, unitPrice: line.unitPrice });
      continue;
    }
    const left = available.get(line.product.id) ?? 0;
    if (left <= 0) continue;
    const qty = Math.min(left, line.quantity);
    available.set(line.product.id, left - qty);
    rest.push({ productId: line.product.id, quantity: qty, description: line.description, unitPrice: line.unitPrice });
  }

  const lines = [...rest, ...offerLines];
  const total = round2(lines.reduce((sum, l) => sum + l.unitPrice * l.quantity, 0));
  return { lines, applied, total };
}

function descriptionFor(cart: CartLineLike[], productId: string): string {
  return cart.find((l) => l.product?.id === productId)?.description ?? 'Producto';
}
