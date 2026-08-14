import { eq } from 'drizzle-orm';
import { db, schema } from './db';

type UpdateSettings = Partial<{
  businessName: string;
  address: string;
  phone: string;
  ticketFooter: string;
  whatsappNumber: string;
  cardSurchargePercent: number;
}>;

export const settingsService = {
  async getSettings() {
    const existing = await db.query.settings.findFirst();
    if (existing) return existing;
    const [created] = await db.insert(schema.settings).values({}).returning();
    return created;
  },

  async updateSettings(data: UpdateSettings) {
    const current = await settingsService.getSettings();
    const { cardSurchargePercent, ...rest } = data;
    const [updated] = await db
      .update(schema.settings)
      .set({
        ...rest,
        ...(cardSurchargePercent !== undefined ? { cardSurchargePercent: String(cardSurchargePercent) } : {}),
        updatedAt: new Date(),
      })
      .where(eq(schema.settings.id, current.id))
      .returning();
    return updated;
  },
};
