import { and, desc as descOrder, eq, ilike, inArray, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';
import { ledgerService, ClientNotFoundError } from './ledger';
import { isUuid } from '$lib/checkout-guards';
import { isPositiveExactCents } from '$lib/ai-guards';
import { claimSubmitKey } from './submit-key';
import { CONSUMIDOR_FINAL_CUIT } from '$lib/pos-debt';

export const DuplicateCuitError = () =>
  new BusinessError('Ya existe un cliente registrado con ese CUIT', 409, 'DUPLICATE_CUIT');

type NewClient = Partial<typeof schema.clients.$inferInsert> & { name: string };

// `?order=` whitelist; anything else sorts by name. Literal identifiers in the balance subquery:
// a single-table select renders `${column}` unqualified, which would bind to AccountTransaction.
const CLIENT_ORDER: Record<string, AnyColumn | SQL> = {
  cuit: schema.clients.cuit,
  balance: sql`coalesce((select t."balance" from "AccountTransaction" t where t."clientId" = "Client"."id" order by t."seq" desc limit 1), 0)`,
  active: schema.clients.isActive,
};

export const clientService = {
  async finalConsumerId() {
    const client = await db.query.clients.findFirst({
      columns: { id: true },
      where: and(eq(schema.clients.cuit, CONSUMIDOR_FINAL_CUIT), eq(schema.clients.isActive, true)),
    });
    if (!client) throw new BusinessError('No se encontró un Consumidor Final activo.', 400, 'CONSUMIDOR_FINAL_NOT_FOUND');
    return client.id;
  },

  /** `withBalance: false` skips the ledger lookup for pickers that never show it (balance is then 0). */
  async findAll(
    filters: { search?: string; active?: boolean; page?: number; limit?: number; order?: string; desc?: boolean; withBalance?: boolean } = {},
  ) {
    const { search, active, page = 1, limit = 50, order = '', desc = false, withBalance = true } = filters;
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

    const by = Object.hasOwn(CLIENT_ORDER, order) ? CLIENT_ORDER[order] : schema.clients.name;
    const clients = await db
      .select()
      .from(schema.clients)
      .where(where)
      .orderBy(sql`${by} ${sql.raw(desc ? 'desc' : 'asc')} nulls last`, schema.clients.id)
      .limit(limit)
      .offset(offset);
    const total = await db.$count(schema.clients, where);

    // One query for the page: the latest ledger row per client holds its running balance.
    const ids = clients.map((c) => c.id);
    const { accountTransactions: at } = schema;
    const rows = withBalance && ids.length
      ? await db
          .selectDistinctOn([at.clientId], { clientId: at.clientId, balance: at.balance })
          .from(at)
          .where(inArray(at.clientId, ids))
          .orderBy(at.clientId, descOrder(at.seq))
      : [];
    const balances = new Map(rows.map((r) => [r.clientId, Number(r.balance)]));
    const data = clients.map((client) => ({ ...client, balance: balances.get(client.id) ?? 0 }));

    return { data, total, page, limit };
  },

  async findById(id: string) {
    if (!isUuid(id)) throw ClientNotFoundError();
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

  async registerPayment(id: string, amount: number, description?: string, submitKey?: unknown) {
    if (!isUuid(id)) throw ClientNotFoundError();
    if (!isPositiveExactCents(amount)) {
      throw new BusinessError('El importe debe ser mayor a 0, con hasta 2 decimales.', 400, 'INVALID_AMOUNT');
    }
    return db.transaction(async (tx) => {
      await claimSubmitKey(tx, submitKey);
      return ledgerService.payment(tx, id, amount, description);
    });
  },
};
