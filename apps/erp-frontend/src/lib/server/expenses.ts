import { and, desc, eq, ilike, sql, type AnyColumn } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError } from './catalog';
import { isUuid } from '$lib/checkout-guards';
import { isValidCashAmount } from '$lib/cash-session-guards';
import { round2 } from '$lib/utils';
import { parseCivilDate } from './date';
import { claimSubmitKey } from './submit-key';

type ExpenseCategory = (typeof schema.expenseCategoryEnum.enumValues)[number];

// `?order=` whitelist; anything else sorts by date. Enums sort in declaration order.
const EXPENSE_ORDER: Record<string, AnyColumn> = {
  category: schema.expenses.category,
  description: schema.expenses.description,
  amount: schema.expenses.amount,
  status: schema.expenses.status,
};

export const expenseService = {
  async create(data: { category: ExpenseCategory; amount: number; description: string; date?: string }, submitKey?: unknown) {
    if (!isValidCashAmount(data.amount, true)) {
      throw new BusinessError('El monto debe ser mayor a 0, con hasta 2 decimales.', 400, 'INVALID_AMOUNT');
    }
    // Validated before the insert: an invalid calendar date throws a 400.
    const date = data.date ? parseCivilDate(data.date) : new Date();
    return db.transaction(async (tx) => {
      await claimSubmitKey(tx, submitKey);
      const [expense] = await tx
        .insert(schema.expenses)
        .values({
          category: data.category,
          amount: String(round2(data.amount)),
          description: data.description,
          date,
          status: 'ACTIVE',
        })
        .returning();
      return expense;
    });
  },

  async findAll(filters: { page?: number; limit?: number; search?: string; order?: string; desc?: boolean } = {}) {
    const { page = 1, limit = 50, search, order = '', desc: descending = false } = filters;
    const offset = (page - 1) * limit;

    const where = search ? ilike(schema.expenses.description, `%${search}%`) : undefined;
    const by = Object.hasOwn(EXPENSE_ORDER, order) ? EXPENSE_ORDER[order] : schema.expenses.date;
    const data = await db.query.expenses.findMany({
      where,
      orderBy: [descending ? desc(by) : by, schema.expenses.id],
      limit,
      offset,
    });
    const total = await db.$count(schema.expenses, where);
    // Sum over every active expense, not just the current page.
    const [{ activeTotal }] = await db
      .select({ activeTotal: sql<string>`coalesce(sum(${schema.expenses.amount}), 0)` })
      .from(schema.expenses)
      .where(eq(schema.expenses.status, 'ACTIVE'));

    return { data, total, activeTotal: Number(activeTotal), page, limit };
  },

  async cancel(id: string) {
    const notFound = () => new BusinessError('Gasto operativo no encontrado', 404, 'EXPENSE_NOT_FOUND');
    if (!isUuid(id)) throw notFound();

    return db.transaction(async (tx: Tx) => {
      // Global lock order: CashSession -> CashMovement -> Expense (same as cashSessionService.cancelMovement).
      const [link] = await tx
        .select({ id: schema.cashMovements.id, cashSessionId: schema.cashMovements.cashSessionId })
        .from(schema.cashMovements)
        .where(eq(schema.cashMovements.expenseId, id))
        .limit(1);

      if (link) {
        const [session] = await tx
          .select({ status: schema.cashSessions.status })
          .from(schema.cashSessions)
          .where(eq(schema.cashSessions.id, link.cashSessionId))
          .for('update');
        if (session?.status !== 'OPEN') {
          throw new BusinessError('No se puede anular un gasto vinculado a una caja ya cerrada.', 409, 'CASH_SESSION_CLOSED');
        }
        await tx.select({ id: schema.cashMovements.id }).from(schema.cashMovements).where(eq(schema.cashMovements.id, link.id)).for('update');
      }

      const [expense] = await tx
        .select({ status: schema.expenses.status })
        .from(schema.expenses)
        .where(eq(schema.expenses.id, id))
        .for('update');
      if (!expense) throw notFound();
      if (expense.status !== 'ACTIVE') throw new BusinessError('El gasto operativo ya se encuentra anulado', 409, 'EXPENSE_NOT_CANCELLABLE');

      const now = new Date();
      if (link) {
        await tx
          .update(schema.cashMovements)
          .set({ status: 'CANCELLED', updatedAt: now })
          .where(and(eq(schema.cashMovements.id, link.id), eq(schema.cashMovements.status, 'ACTIVE')));
      }
      const [updated] = await tx
        .update(schema.expenses)
        .set({ status: 'CANCELLED', updatedAt: now })
        .where(eq(schema.expenses.id, id))
        .returning();
      return updated;
    });
  },
};
