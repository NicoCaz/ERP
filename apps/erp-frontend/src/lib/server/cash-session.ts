import { and, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError } from './catalog';
import { buildSalaryDescription } from '$lib/cash-employees';
import { cashEmployeeService } from './cash-employees';
import { computeMovementCashSnapshot } from '$lib/cash-voucher';
import { argentineDayRangeUtc } from '$lib/pos-invoicing';

export type SalesChannel = (typeof schema.salesChannelEnum.enumValues)[number];
type CashMovementType = (typeof schema.cashMovementTypeEnum.enumValues)[number];

export function parseSalesChannel(value: unknown): SalesChannel {
  if (value === 'LOCAL' || value === 'DISTRIBUIDORA') return value;
  throw new BusinessError('Indicá la caja: local o mayorista.', 400, 'INVALID_CHANNEL');
}

export function openSessionWhere(channel: SalesChannel, cajaNumber: number = 1) {
  return and(
    eq(schema.cashSessions.status, 'OPEN'),
    eq(schema.cashSessions.channel, channel),
    eq(schema.cashSessions.cajaNumber, cajaNumber),
  );
}

export const NoCashSessionOpenError = () =>
  new BusinessError('No hay una sesión de caja abierta. Abrí una sesión antes de vender.', 400, 'NO_CASH_SESSION_OPEN');
export const CashSessionAlreadyClosedError = () =>
  new BusinessError('La caja ya está cerrada.', 409, 'CASH_SESSION_ALREADY_CLOSED');
/** Reads the open session inside `tx` with FOR SHARE, so a concurrent close waits for this write. */
export async function lockOpenSession(tx: Tx, channel: SalesChannel, cajaNumber: number = 1) {
  const [session] = await tx
    .select()
    .from(schema.cashSessions)
    .where(openSessionWhere(channel, cajaNumber))
    .limit(1)
    .for('share');
  return session;
}
export const InvalidCashMovementError = (msg: string) =>
  new BusinessError(msg, 400, 'INVALID_CASH_MOVEMENT');
export const CashMovementNotCancellableError = () =>
  new BusinessError('El movimiento ya está anulado o la caja está cerrada.', 409, 'CASH_MOVEMENT_NOT_CANCELLABLE');

const EXPENSE_CATEGORY = { SUPPLIER: 'SUPPLIERS', SALARY: 'SALARIES' } as const satisfies Record<
  Exclude<CashMovementType, 'WITHDRAWAL'>,
  (typeof schema.expenseCategoryEnum.enumValues)[number]
>;

async function getActive(channel: SalesChannel, cajaNumber: number = 1) {
  return db.query.cashSessions.findFirst({ where: openSessionWhere(channel, cajaNumber) });
}

export const cashSessionService = {
  getActive,

  async open(userId: string, data: { channel: SalesChannel; openingCash: number; cajaNumber?: number }) {
    const cajaNumber = data.cajaNumber ?? 1;
    const existing = await getActive(data.channel, cajaNumber);
    if (existing) throw new BusinessError(`Ya hay una sesión de caja abierta en la Caja ${cajaNumber}. Cerrala antes de abrir otra.`, 409, 'CASH_SESSION_ALREADY_OPEN');

    const [session] = await db
      .insert(schema.cashSessions)
      .values({
        userId,
        channel: data.channel,
        cajaNumber,
        openingCash: String(data.openingCash),
        status: 'OPEN',
        // Igual que closedAt: el DEFAULT now() de la DB de prod escribe hora AR, no UTC.
        openedAt: new Date(),
      })
      .returning();
    return session;
  },

  async close(userId: string, data: { closingCash: number; channel: SalesChannel; cajaNumber?: number }) {
    const cajaNumber = data.cajaNumber ?? 1;
    const session = await getActive(data.channel, cajaNumber);
    if (!session) throw NoCashSessionOpenError();

    // Lock order: session row first. Sales/movements hold FOR SHARE on it, so close waits for them.
    return db.transaction(async (tx: Tx) => {
      const [locked] = await tx
        .select({ status: schema.cashSessions.status })
        .from(schema.cashSessions)
        .where(eq(schema.cashSessions.id, session.id))
        .for('update');
      if (locked?.status !== 'OPEN') throw CashSessionAlreadyClosedError();

      const [updated] = await tx
        .update(schema.cashSessions)
        .set({ status: 'CLOSED', closingCash: String(data.closingCash), closedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(schema.cashSessions.id, session.id), eq(schema.cashSessions.status, 'OPEN')))
        .returning();
      if (!updated) throw CashSessionAlreadyClosedError();
      return updated;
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
      cajaNumber?: number;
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

    if (data.type === 'WITHDRAWAL' && (data.payee?.trim().length ?? 0) < 2) {
      throw InvalidCashMovementError('Indicá quién retira el dinero.');
    }

    let salaryPayee: string | null = null;
    if (data.type === 'SALARY') {
      const employee = data.payee ? await cashEmployeeService.findActiveByName(data.payee) : null;
      if (!employee) {
        throw InvalidCashMovementError('Elegí un empleado activo para registrar el pago.');
      }
      salaryPayee = employee.name;
    }

    return db.transaction(async (tx: Tx) => {
      const session = await lockOpenSession(tx, data.channel, data.cajaNumber ?? 1);
      if (!session) throw NoCashSessionOpenError();

      const payee = data.type === 'SALARY' ? salaryPayee : data.payee?.trim() || null;
      const description = data.type === 'SALARY' ? buildSalaryDescription(payee!, motivo) : motivo;

      let expenseId: string | null = null;
      if (data.type !== 'WITHDRAWAL') {
        const [expense] = await tx
          .insert(schema.expenses)
          .values({
            category: EXPENSE_CATEGORY[data.type],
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

      const [cashPaid] = await tx
        .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
        .from(schema.payments)
        .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
        .where(
          and(
            eq(schema.orders.cashSessionId, session.id),
            ne(schema.orders.status, 'CANCELLED'),
            eq(schema.payments.method, 'CASH'),
          ),
        );

      const [activeMoved] = await tx
        .select({ total: sql<string>`coalesce(sum(${schema.cashMovements.amount}), 0)` })
        .from(schema.cashMovements)
        .where(
          and(
            eq(schema.cashMovements.cashSessionId, session.id),
            eq(schema.cashMovements.status, 'ACTIVE'),
          ),
        );

      const snapshot = computeMovementCashSnapshot({
        openingCash: Number(session.openingCash),
        totalCash: Number(cashPaid?.total ?? 0),
        totalActiveWithdrawnAfter: Number(activeMoved?.total ?? 0),
        movementAmount: data.amount,
      });

      return { ...movement, ...snapshot };
    });
  },

  async cancelMovement(userId: string, movementId: string) {
    return db.transaction(async (tx: Tx) => {
      // Read the movement's session id unlocked, then lock in the same order as sales and
      // movements (session row first) so a concurrent close waits for this cancel.
      const [ref] = await tx
        .select({ cashSessionId: schema.cashMovements.cashSessionId })
        .from(schema.cashMovements)
        .where(eq(schema.cashMovements.id, movementId));
      if (!ref) throw new BusinessError('Movimiento de caja no encontrado', 404, 'CASH_MOVEMENT_NOT_FOUND');

      const [session] = await tx
        .select({ id: schema.cashSessions.id })
        .from(schema.cashSessions)
        .where(and(eq(schema.cashSessions.id, ref.cashSessionId), eq(schema.cashSessions.status, 'OPEN')))
        .for('share');
      const [movement] = await tx
        .select()
        .from(schema.cashMovements)
        .where(eq(schema.cashMovements.id, movementId))
        .for('update');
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
    if (filters.from) conditions.push(gte(schema.cashMovements.createdAt, argentineDayRangeUtc(filters.from).from));
    if (filters.to) conditions.push(lt(schema.cashMovements.createdAt, argentineDayRangeUtc(filters.to).to));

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

  async getSessionSummary(channel: SalesChannel, cajaNumber: number = 1) {
    const session = await getActive(channel, cajaNumber);
    if (!session) return null;

    const [salesAgg] = await db
      .select({ count: sql<number>`count(*)::int`, total: sql<string>`coalesce(sum(${schema.orders.total}), 0)` })
      .from(schema.orders)
      .where(and(eq(schema.orders.cashSessionId, session.id), ne(schema.orders.status, 'CANCELLED')));

    const sessionOrders = await db.query.orders.findMany({
      where: and(eq(schema.orders.cashSessionId, session.id), ne(schema.orders.status, 'CANCELLED')),
      with: { priceTier: { columns: { name: true, isDefault: true } } },
    });

    let minoristaCount = 0;
    let minoristaTotal = 0;
    let mayoristaCount = 0;
    let mayoristaTotal = 0;

    for (const o of sessionOrders) {
      const tot = Number(o.total);
      if (o.priceTier?.name === 'Mayorista' || o.priceTier?.isDefault === false) {
        mayoristaCount++;
        mayoristaTotal += tot;
      } else {
        minoristaCount++;
        minoristaTotal += tot;
      }
    }

    const paid = await db
      .select({ method: schema.payments.method, total: sql<string>`sum(${schema.payments.amount})` })
      .from(schema.payments)
      .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
      .where(and(eq(schema.orders.cashSessionId, session.id), ne(schema.orders.status, 'CANCELLED')))
      .groupBy(schema.payments.method);
    const byMethod = Object.fromEntries(paid.map((p) => [p.method, Number(p.total)]));

    const [movements, activeEmployees] = await Promise.all([
      db.query.cashMovements.findMany({
        where: eq(schema.cashMovements.cashSessionId, session.id),
        orderBy: desc(schema.cashMovements.createdAt),
      }),
      cashEmployeeService.list({ activeOnly: true }),
    ]);

    const totalWithdrawn = movements
      .filter((m) => m.status === 'ACTIVE')
      .reduce((sum, m) => sum + Number(m.amount), 0);

    const openingCash = Number(session.openingCash);
    const totalCash = byMethod.CASH ?? 0;
    const totalCard = byMethod.CARD ?? 0;
    const totalQr = byMethod.QR ?? 0;
    const totalTransfer = byMethod.TRANSFER ?? 0;
    const totalAccount = byMethod.ACCOUNT ?? 0;

    return {
      sessionId: session.id,
      openedAt: session.openedAt,
      openingCash,
      salesCount: salesAgg?.count ?? 0,
      salesTotal: Number(salesAgg?.total ?? 0),
      minoristaCount,
      minoristaTotal,
      mayoristaCount,
      mayoristaTotal,
      totalCash,
      totalCard,
      totalQr,
      totalTransfer,
      totalAccount,
      totalWithdrawn,
      movements,
      employees: activeEmployees.map((e) => e.name),
      expectedCash: openingCash + totalCash - totalWithdrawn,
    };
  },
};
