import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

type ExpenseCategory = (typeof schema.expenseCategoryEnum.enumValues)[number];

export const ExpenseNotFoundError = () =>
  new BusinessError('Gasto operativo no encontrado', 404, 'EXPENSE_NOT_FOUND');
export const ExpenseNotCancellableError = () =>
  new BusinessError('El gasto operativo ya se encuentra anulado', 409, 'EXPENSE_NOT_CANCELLABLE');

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

export const expenseService = {
  async create(data: { category: ExpenseCategory; amount: number; description: string; date?: string }) {
    const [expense] = await db
      .insert(schema.expenses)
      .values({
        category: data.category,
        amount: String(data.amount),
        description: data.description,
        date: data.date ? new Date(data.date) : new Date(),
        status: 'ACTIVE',
      })
      .returning();
    return expense;
  },

  async findAll(filters: {
    page?: number;
    limit?: number;
    category?: string;
    from?: string;
    to?: string;
    status?: string;
  } = {}) {
    const { page = 1, limit = 50, category, from, to, status } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (category) conditions.push(eq(schema.expenses.category, category as ExpenseCategory));
    if (status) conditions.push(eq(schema.expenses.status, status as any));
    if (from) conditions.push(gte(schema.expenses.date, new Date(from)));
    if (to) conditions.push(lte(schema.expenses.date, endOfDay(to)));
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.expenses.findMany({
      where,
      orderBy: desc(schema.expenses.date),
      limit,
      offset,
    });
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.expenses)
      .where(where);

    return { data, total, page, limit };
  },

  async cancel(id: string) {
    const expense = await db.query.expenses.findFirst({ where: eq(schema.expenses.id, id) });
    if (!expense) throw ExpenseNotFoundError();
    if (expense.status === 'CANCELLED') throw ExpenseNotCancellableError();

    const [updated] = await db
      .update(schema.expenses)
      .set({ status: 'CANCELLED', updatedAt: new Date() })
      .where(eq(schema.expenses.id, id))
      .returning();

    await db
      .update(schema.cashMovements)
      .set({ status: 'CANCELLED', updatedAt: new Date() })
      .where(and(eq(schema.cashMovements.expenseId, id), eq(schema.cashMovements.status, 'ACTIVE')));

    return updated;
  },
};
