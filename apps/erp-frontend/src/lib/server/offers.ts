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

export interface OfferDataInput {
  name: string;
  type: 'QTY_BREAK' | 'COMBO';
  totalPrice?: number;
  discountType?: 'FIXED' | 'PAY_X_GET_Y' | 'PERCENTAGE';
  payQuantity?: number | null;
  discountPercent?: number | null;
  items: OfferItemInput[];
}

export const offersService = {
  async getOffers(includeInactive = false) {
    return db.query.offers.findMany({
      where: includeInactive ? undefined : eq(schema.offers.isActive, true),
      with: {
        items: {
          orderBy: (item, { asc }) => asc(item.id),
          with: {
            product: {
              columns: { id: true, name: true, sku: true, barcode: true, imageUrl: true, unitLabel: true, minStock: true },
              with: {
                prices: { with: { priceTier: true } },
                inventory: { columns: { quantity: true } },
              },
            },
          },
        },
      },
      orderBy: (o, { asc }) => [asc(o.name), asc(o.id)],
    });
  },

  async createOffer(data: OfferDataInput) {
    const [offer] = await this.createOffers([data]);
    return offer;
  },

  async createOffers(offers: OfferDataInput[]) {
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
            totalPrice: String(data.totalPrice ?? 0),
            discountType: data.discountType ?? 'FIXED',
            payQuantity: data.payQuantity ?? null,
            discountPercent: data.discountPercent != null ? String(data.discountPercent) : null,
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

  async setOfferActive(id: string, isActive: boolean) {
    const [offer] = await db
      .update(schema.offers)
      .set({ isActive, updatedAt: new Date() })
      .where(eq(schema.offers.id, id))
      .returning();
    if (!offer) throw OfferNotFoundError();
    return offer;
  },
  async getOfferById(id: string) {
    const offer = await db.query.offers.findFirst({
      where: eq(schema.offers.id, id),
      with: {
        items: {
          with: {
            product: {
              columns: { id: true, name: true, sku: true, barcode: true },
              with: { prices: { with: { priceTier: true } } },
            },
          },
        },
      },
    });
    if (!offer) throw OfferNotFoundError();
    return offer;
  },

  async updateOffer(id: string, data: OfferDataInput) {
    if (!data.items.length) throw OfferNeedsItemsError();

    return db.transaction(async (tx) => {
      const [existing] = await tx
        .select()
        .from(schema.offers)
        .where(eq(schema.offers.id, id));
      if (!existing) throw OfferNotFoundError();

      const [updated] = await tx
        .update(schema.offers)
        .set({
          name: data.name,
          type: data.type,
          totalPrice: String(data.totalPrice ?? 0),
          discountType: data.discountType ?? "FIXED",
          payQuantity: data.payQuantity ?? null,
          discountPercent: data.discountPercent != null ? String(data.discountPercent) : null,
          updatedAt: new Date(),
        })
        .where(eq(schema.offers.id, id))
        .returning();

      await tx.delete(schema.offerItems).where(eq(schema.offerItems.offerId, id));
      await tx.insert(schema.offerItems).values(
        data.items.map((item) => ({
          offerId: id,
          productId: item.productId,
          quantity: item.quantity,
        })),
      );

      return updated;
    });
  },

  async deleteOffer(id: string) {
    const [deleted] = await db
      .delete(schema.offers)
      .where(eq(schema.offers.id, id))
      .returning();
    if (!deleted) throw OfferNotFoundError();
    return deleted;
  },
};
