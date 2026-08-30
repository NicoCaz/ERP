import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, schema, type DB } from './db';
import { BusinessError } from './catalog';
import { isCashEmployee } from '$lib/cash-employees';

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
export type SalesChannel = (typeof schema.salesChannelEnum.enumValues)[number];
type CashMovementType = (typeof schema.cashMovementTypeEnum.enumValues)[number];

export function parseSalesChannel(value: unknown): SalesChannel {
  if (value === 'LOCAL' || value === 'DISTRIBUIDORA') return value;
  throw new BusinessError('Indicá la caja: local o mayorista.', 400, 'INVALID_CHANNEL');
}

function openSessionWhere(userId: string, channel: SalesChannel) {
  return and(
    eq(schema.cashSessions.userId, userId),
    eq(schema.cashSessions.status, 'OPEN'),
    eq(schema.cashSessions.channel, channel),
  );
}

export const NoCashSessionOpenError = () =>
  new BusinessError('No hay una sesión de caja abierta. Abrí una sesión antes de vender.', 400, 'NO_CASH_SESSION_OPEN');
export const CashSessionAlreadyOpenError = () =>
  new BusinessError('Ya tenés una sesión de caja abierta. Cerrala antes de abrir otra.', 409, 'CASH_SESSION_ALREADY_OPEN');
export const CashSessionAlreadyClosedError = () =>
  new BusinessError('La sesión de caja ya está cerrada.', 409, 'CASH_SESSION_ALREADY_CLOSED');
export const InvalidCashMovementError = (msg: string) =>
  new BusinessError(msg, 400, 'INVALID_CASH_MOVEMENT');
export const CashMovementNotFoundError = () =>
  new BusinessError('Movimiento de caja no encontrado', 404, 'CASH_MOVEMENT_NOT_FOUND');
export const CashMovementNotCancellableError = () =>
  new BusinessError('El movimiento ya está anulado o la caja está cerrada.', 409, 'CASH_MOVEMENT_NOT_CANCELLABLE');

function expenseCategoryFor(
  type: Exclude<CashMovementType, 'WITHDRAWAL'>,
): (typeof schema.expenseCategoryEnum.enumValues)[number] {
  switch (type) {
    case 'SUPPLIER':
      return 'SUPPLIERS';
    case 'SALARY':
      return 'SALARIES';
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

function describeMovement(type: CashMovementType, motivo: string, payee?: string | null): string {
  const reason = motivo.trim();
  switch (type) {
    case 'SALARY':
      return `Pago diario — ${payee} — ${reason}`;
    case 'SUPPLIER':
    case 'WITHDRAWAL':
      return reason;
    default: {
      const _exhaustive: never = type;
      return _exhaustive;
    }
  }
}

export const cashSessionService = {
  async open(userId: string, data: { channel: SalesChannel; openingCash: number }) {
    const existing = await db.query.cashSessions.findFirst({
      where: openSessionWhere(userId, data.channel),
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

  async close(userId: string, data: { closingCash: number; channel: SalesChannel }) {
    const session = await db.query.cashSessions.findFirst({
      where: openSessionWhere(userId, data.channel),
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

  async getActive(userId: string, channel: SalesChannel) {
    return db.query.cashSessions.findFirst({
      where: openSessionWhere(userId, channel),
    });
  },

  async findById(id: string) {
    return db.query.cashSessions.findFirst({
      where: eq(schema.cashSessions.id, id),
      with: { orders: true, user: { columns: { id: true, username: true, role: true } } },
    });
  },

  async listMovements(userId: string, channel: SalesChannel) {
    const session = await db.query.cashSessions.findFirst({
      where: openSessionWhere(userId, channel),
    });
    if (!session) return [];

    return db.query.cashMovements.findMany({
      where: eq(schema.cashMovements.cashSessionId, session.id),
      orderBy: desc(schema.cashMovements.createdAt),
    });
  },

  async createMovement(
    userId: string,
    data: {
      channel: SalesChannel;
      type: CashMovementType;
      amount: number;
      description?: string;
      payee?: string;
    },
  ) {
    if (!schema.cashMovementTypeEnum.enumValues.includes(data.type)) {
      throw InvalidCashMovementError('Tipo inválido. Usá retiro, proveedor o sueldo.');
    }

    if (!Number.isFinite(data.amount) || data.amount <= 0) {
      throw InvalidCashMovementError('El monto debe ser mayor a 0.');
    }

    const motivo = data.description?.trim() ?? '';
    if (motivo.length < 3) {
      throw InvalidCashMovementError('Indicá el motivo de la extracción.');
    }

    if (data.type === 'SALARY' && (!data.payee || !isCashEmployee(data.payee))) {
      throw InvalidCashMovementError('Elegí a quién se le paga: Maxi, Nico o Gero.');
    }

    return db.transaction(async (tx: Tx) => {
      const session = await tx.query.cashSessions.findFirst({
        where: openSessionWhere(userId, data.channel),
      });
      if (!session) throw NoCashSessionOpenError();

      const payee = data.type === 'SALARY' ? data.payee : data.payee?.trim() || null;
      const description = describeMovement(data.type, motivo, payee);

      let expenseId: string | null = null;
      if (data.type !== 'WITHDRAWAL') {
        const [expense] = await tx
          .insert(schema.expenses)
          .values({
            category: expenseCategoryFor(data.type),
            amount: String(data.amount),
            description,
            date: new Date(),
            status: 'ACTIVE',
          })
          .returning();
        expenseId = expense.id;
      }

      const [movement] = await tx
        .insert(schema.cashMovements)
        .values({
          cashSessionId: session.id,
          type: data.type,
          amount: String(data.amount),
          description,
          payee,
          expenseId,
          status: 'ACTIVE',
        })
        .returning();
      return movement;
    });
  },

  async cancelMovement(userId: string, movementId: string) {
    return db.transaction(async (tx: Tx) => {
      const movement = await tx.query.cashMovements.findFirst({
        where: eq(schema.cashMovements.id, movementId),
      });
      if (!movement) throw CashMovementNotFoundError();

      const session = await tx.query.cashSessions.findFirst({
        where: and(
          eq(schema.cashSessions.id, movement.cashSessionId),
          eq(schema.cashSessions.userId, userId),
          eq(schema.cashSessions.status, 'OPEN'),
        ),
      });
      if (!session) throw CashMovementNotCancellableError();
      if (movement.status === 'CANCELLED') throw CashMovementNotCancellableError();

      if (movement.expenseId) {
        await tx
          .update(schema.expenses)
          .set({ status: 'CANCELLED', updatedAt: new Date() })
          .where(eq(schema.expenses.id, movement.expenseId));
      }

      const [updated] = await tx
        .update(schema.cashMovements)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(eq(schema.cashMovements.id, movement.id))
        .returning();
      return updated;
    });
  },

  async listSalaryPayments(filters: { from?: string; to?: string; payee?: string } = {}) {
    const conditions = [
      eq(schema.cashMovements.type, 'SALARY' as const),
      eq(schema.cashMovements.status, 'ACTIVE' as const),
    ];
    if (filters.payee) conditions.push(eq(schema.cashMovements.payee, filters.payee));
    if (filters.from) conditions.push(gte(schema.cashMovements.createdAt, new Date(filters.from)));
    if (filters.to) {
      const to = new Date(filters.to);
      to.setUTCHours(23, 59, 59, 999);
      conditions.push(lte(schema.cashMovements.createdAt, to));
    }

    const rows = await db.query.cashMovements.findMany({
      where: and(...conditions),
      orderBy: desc(schema.cashMovements.createdAt),
      with: { cashSession: { columns: { channel: true, openedAt: true } } },
    });

    const totalsByPayee = new Map<string, number>();
    for (const row of rows) {
      const name = row.payee ?? 'Sin asignar';
      totalsByPayee.set(name, (totalsByPayee.get(name) ?? 0) + Number(row.amount));
    }

    return {
      payments: rows,
      totals: [...totalsByPayee.entries()].map(([payee, total]) => ({ payee, total })),
    };
  },

  async getSessionSummary(userId: string, channel: SalesChannel) {
    const session = await db.query.cashSessions.findFirst({
      where: openSessionWhere(userId, channel),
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

    const [qrAgg] = await db
      .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
      .where(and(eq(schema.orders.cashSessionId, session.id), eq(schema.payments.method, 'QR')));

    const [transferAgg] = await db
      .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
      .where(and(eq(schema.orders.cashSessionId, session.id), eq(schema.payments.method, 'TRANSFER')));

    const [accountAgg] = await db
      .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
      .where(and(eq(schema.orders.cashSessionId, session.id), eq(schema.payments.method, 'ACCOUNT')));

    const movements = await db.query.cashMovements.findMany({
      where: eq(schema.cashMovements.cashSessionId, session.id),
      orderBy: desc(schema.cashMovements.createdAt),
    });

    const totalWithdrawn = movements
      .filter((m) => m.status === 'ACTIVE')
      .reduce((sum, m) => sum + Number(m.amount), 0);

    const openingCash = Number(session.openingCash);
    const totalCash = Number(cashAgg?.total ?? 0);
    const totalCard = Number(cardAgg?.total ?? 0);
    const totalQr = Number(qrAgg?.total ?? 0);
    const totalTransfer = Number(transferAgg?.total ?? 0);
    const totalAccount = Number(accountAgg?.total ?? 0);

    return {
      sessionId: session.id,
      openedAt: session.openedAt,
      openingCash,
      salesCount: salesAgg?.count ?? 0,
      salesTotal: Number(salesAgg?.total ?? 0),
      totalCash,
      totalCard,
      totalQr,
      totalTransfer,
      totalAccount,
      totalWithdrawn,
      movements,
      expectedCash: openingCash + totalCash - totalWithdrawn,
    };
  },
};
