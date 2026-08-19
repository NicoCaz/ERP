import { eq } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

export const OfferNotFoundError = () =>
  new BusinessError('Oferta no encontrada.', 404, 'OFFER_NOT_FOUND');
export const OfferNeedsItemsError = () =>
  new BusinessError('La oferta necesita al menos un producto.', 400, 'OFFER_NEEDS_ITEMS');

export interface OfferItemInput {
  productId: string;
  quantity: number;
}

export const offersService = {
  async getOffers(includeInactive = false) {
    return db.query.offers.findMany({
      where: includeInactive ? undefined : eq(schema.offers.isActive, true),
      with: { items: { with: { product: { columns: { id: true, name: true } } } } },
      orderBy: (o, { desc }) => desc(o.createdAt),
    });
  },

  async getOfferById(id: string) {
    const offer = await db.query.offers.findFirst({
      where: eq(schema.offers.id, id),
      with: { items: { with: { product: { columns: { id: true, name: true } } } } },
    });
    if (!offer) throw OfferNotFoundError();
    return offer;
  },

  async createOffer(data: {
    name: string;
    type: 'QTY_BREAK' | 'COMBO';
    totalPrice: number;
    items: OfferItemInput[];
  }) {
    if (!data.items.length) throw OfferNeedsItemsError();

    const created = await this.createOffers([data]);
    const offer = created[0];
    if (!offer) throw OfferNeedsItemsError();
    return offer;
  },

  async createOffers(
    offers: Array<{
      name: string;
      type: 'QTY_BREAK' | 'COMBO';
      totalPrice: number;
      items: OfferItemInput[];
    }>,
  ) {
    if (offers.some((o) => !o.items.length)) throw OfferNeedsItemsError();

    return db.transaction(async (tx) => {
      const created = [];
      const now = new Date();
      for (const data of offers) {
        const [offer] = await tx
          .insert(schema.offers)
          .values({
            name: data.name,
            type: data.type,
            totalPrice: String(data.totalPrice),
            updatedAt: now,
          })
          .returning();

        await tx.insert(schema.offerItems).values(
          data.items.map((item) => ({
            offerId: offer.id,
            productId: item.productId,
            quantity: item.quantity,
          })),
        );
        created.push(offer);
      }
      return created;
    });
  },

  async updateOffer(
    id: string,
    data: { name: string; type: 'QTY_BREAK' | 'COMBO'; totalPrice: number; items: OfferItemInput[] },
  ) {
    if (!data.items.length) throw OfferNeedsItemsError();

    return db.transaction(async (tx) => {
      const [offer] = await tx
        .update(schema.offers)
        .set({
          name: data.name,
          type: data.type,
          totalPrice: String(data.totalPrice),
          updatedAt: new Date(),
        })
        .where(eq(schema.offers.id, id))
        .returning();
      if (!offer) throw OfferNotFoundError();

      await tx.delete(schema.offerItems).where(eq(schema.offerItems.offerId, id));
      await tx.insert(schema.offerItems).values(
        data.items.map((item) => ({
          offerId: id,
          productId: item.productId,
          quantity: item.quantity,
        })),
      );

      return offer;
    });
  },

  async setOfferActive(id: string, isActive: boolean) {
    const [offer] = await db
      .update(schema.offers)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(schema.offers.id, id))
      .returning();
    if (!offer) throw OfferNotFoundError();
    return offer;
  },

  // Ofertas cuyas cantidades requeridas están todas cubiertas por el carrito actual.
  // ponytail: exige quantity exacta por producto (no partición de una línea entre oferta+precio normal).
  async getApplicableOffers(cartItems: Array<{ productId: string; quantity: number }>) {
    const active = await this.getOffers(false);
    const cartQty = new Map(cartItems.map((c) => [c.productId, c.quantity]));

    return active.filter((offer) =>
      offer.items.every((item) => (cartQty.get(item.productId) ?? 0) >= item.quantity),
    );
  },
};
