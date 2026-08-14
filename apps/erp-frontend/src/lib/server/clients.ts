import { and, eq, ilike, or, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';
import { ledgerService, ClientNotFoundError } from './ledger';

export { ClientNotFoundError };
export const DuplicateCuitError = () =>
  new BusinessError('Ya existe un cliente registrado con ese CUIT', 409, 'DUPLICATE_CUIT');
export const ClientHasDebtError = () =>
  new BusinessError(
    'No se puede dar de baja al cliente porque tiene saldo pendiente',
    409,
    'CLIENT_HAS_DEBT',
  );

type NewClient = Partial<typeof schema.clients.$inferInsert> & { name: string };

export const clientService = {
  async findAll(filters: { search?: string; active?: boolean; page?: number; limit?: number } = {}) {
    const { search, active, page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (active !== undefined) conditions.push(eq(schema.clients.isActive, active));
    if (search) {
      conditions.push(
        or(
          ilike(schema.clients.name, `%${search}%`),
          ilike(schema.clients.businessName, `%${search}%`),
          ilike(schema.clients.cuit, `%${search}%`),
        ),
      );
    }
    const where = conditions.length ? and(...conditions) : undefined;

    const clients = await db.query.clients.findMany({
      where,
      orderBy: (c, { asc }) => asc(c.name),
      limit,
      offset,
    });
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.clients)
      .where(where);

    const data = await Promise.all(
      clients.map(async (client) => ({ ...client, balance: await ledgerService.getBalance(client.id) })),
    );

    return { data, total, page, limit };
  },

  async findById(id: string) {
    const client = await db.query.clients.findFirst({ where: eq(schema.clients.id, id) });
    if (!client) throw ClientNotFoundError();
    const balance = await ledgerService.getBalance(id);
    return { ...client, balance };
  },

  async create(data: NewClient) {
    if (data.cuit) {
      const existing = await db.query.clients.findFirst({ where: eq(schema.clients.cuit, data.cuit) });
      if (existing) throw DuplicateCuitError();
    }

    let priceTierId = data.priceTierId;
    if (!priceTierId) {
      let defaultTier = await db.query.priceTiers.findFirst({
        where: and(eq(schema.priceTiers.isDefault, true), eq(schema.priceTiers.isActive, true)),
      });
      if (!defaultTier) {
        defaultTier = await db.query.priceTiers.findFirst({
          where: eq(schema.priceTiers.isActive, true),
        });
      }
      if (!defaultTier) {
        [defaultTier] = await db
          .insert(schema.priceTiers)
          .values({ name: 'General', isDefault: true, isActive: true })
          .returning();
      }
      priceTierId = defaultTier.id;
    }

    const [client] = await db
      .insert(schema.clients)
      .values({
        name: data.name,
        businessName: data.businessName,
        cuit: data.cuit,
        phone: data.phone,
        email: data.email,
        address: data.address,
        priceTierId,
      })
      .returning();
    return client;
  },

  async update(id: string, data: Partial<NewClient>) {
    const client = await db.query.clients.findFirst({ where: eq(schema.clients.id, id) });
    if (!client) throw ClientNotFoundError();

    if (data.cuit && data.cuit !== client.cuit) {
      const existing = await db.query.clients.findFirst({ where: eq(schema.clients.cuit, data.cuit) });
      if (existing) throw DuplicateCuitError();
    }
    const [updated] = await db
      .update(schema.clients)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.clients.id, id))
      .returning();
    return updated;
  },

  async softDelete(id: string) {
    const client = await db.query.clients.findFirst({ where: eq(schema.clients.id, id) });
    if (!client) throw ClientNotFoundError();

    const balance = await ledgerService.getBalance(id);
    if (balance > 0) throw ClientHasDebtError();

    await db
      .update(schema.clients)
      .set({ isActive: false, updatedAt: new Date() })
      .where(eq(schema.clients.id, id));
  },

  async registerPayment(id: string, amount: number, description?: string) {
    return db.transaction((tx) => ledgerService.payment(tx, id, amount, description));
  },
};
