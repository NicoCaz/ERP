import { and, eq, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

type SalesChannel = (typeof schema.salesChannelEnum.enumValues)[number];

export const NoCashSessionOpenError = () =>
  new BusinessError('No hay una sesión de caja abierta. Abrí una sesión antes de vender.', 400, 'NO_CASH_SESSION_OPEN');
export const CashSessionAlreadyOpenError = () =>
  new BusinessError('Ya tenés una sesión de caja abierta. Cerrala antes de abrir otra.', 409, 'CASH_SESSION_ALREADY_OPEN');
export const CashSessionAlreadyClosedError = () =>
  new BusinessError('La sesión de caja ya está cerrada.', 409, 'CASH_SESSION_ALREADY_CLOSED');

export const cashSessionService = {
  async open(userId: string, data: { channel: SalesChannel; openingCash: number }) {
    const existing = await db.query.cashSessions.findFirst({
      where: and(eq(schema.cashSessions.userId, userId), eq(schema.cashSessions.status, 'OPEN')),
    });
    if (existing) throw CashSessionAlreadyOpenError();

    const [session] = await db
      .insert(schema.cashSessions)
      .values({
        userId,
        channel: data.channel,
        openingCash: String(data.openingCash),
        status: 'OPEN',
      })
      .returning();
    return session;
  },

  async close(userId: string, data: { closingCash: number }) {
    const session = await db.query.cashSessions.findFirst({
      where: and(eq(schema.cashSessions.userId, userId), eq(schema.cashSessions.status, 'OPEN')),
    });
    if (!session) throw NoCashSessionOpenError();
    if (session.status === 'CLOSED') throw CashSessionAlreadyClosedError();

    const [updated] = await db
      .update(schema.cashSessions)
      .set({ status: 'CLOSED', closingCash: String(data.closingCash), closedAt: new Date(), updatedAt: new Date() })
      .where(eq(schema.cashSessions.id, session.id))
      .returning();
    return updated;
  },

  async getActive(userId: string) {
    return db.query.cashSessions.findFirst({
      where: and(eq(schema.cashSessions.userId, userId), eq(schema.cashSessions.status, 'OPEN')),
    });
  },

  async findById(id: string) {
    return db.query.cashSessions.findFirst({
      where: eq(schema.cashSessions.id, id),
      with: { orders: true, user: { columns: { id: true, username: true, role: true } } },
    });
  },

  async getSessionSummary(userId: string) {
    const session = await db.query.cashSessions.findFirst({
      where: and(eq(schema.cashSessions.userId, userId), eq(schema.cashSessions.status, 'OPEN')),
    });
    if (!session) return null;

    const [salesAgg] = await db
      .select({ count: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${schema.orders.total}), 0)` })
      .from(schema.orders)
      .where(eq(schema.orders.cashSessionId, session.id));

    const [cashAgg] = await db
      .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
      .where(and(eq(schema.orders.cashSessionId, session.id), eq(schema.payments.method, 'CASH')));

    const [cardAgg] = await db
      .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
      .where(and(eq(schema.orders.cashSessionId, session.id), eq(schema.payments.method, 'CARD')));

    const openingCash = Number(session.openingCash);
    const totalCash = Number(cashAgg?.total ?? 0);
    const totalCard = Number(cardAgg?.total ?? 0);

    return {
      sessionId: session.id,
      openedAt: session.openedAt,
      openingCash,
      salesCount: salesAgg?.count ?? 0,
      salesTotal: Number(salesAgg?.total ?? 0),
      totalCash,
      totalCard,
      expectedCash: openingCash + totalCash,
    };
  },
};
