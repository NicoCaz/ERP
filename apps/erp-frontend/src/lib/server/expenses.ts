import { and, desc, eq, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

type ExpenseCategory = (typeof schema.expenseCategoryEnum.enumValues)[number];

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

  async findAll(filters: { page?: number; limit?: number } = {}) {
    const { page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const data = await db.query.expenses.findMany({
      orderBy: desc(schema.expenses.date),
      limit,
      offset,
    });
    const total = await db.$count(schema.expenses);
    // Sum over every active expense, not just the current page.
    const [{ activeTotal }] = await db
      .select({ activeTotal: sql<string>`coalesce(sum(${schema.expenses.amount}), 0)` })
      .from(schema.expenses)
      .where(eq(schema.expenses.status, 'ACTIVE'));

    return { data, total, activeTotal: Number(activeTotal), page, limit };
  },

  async cancel(id: string) {
    const expense = await db.query.expenses.findFirst({ where: eq(schema.expenses.id, id) });
    if (!expense) throw new BusinessError('Gasto operativo no encontrado', 404, 'EXPENSE_NOT_FOUND');
    if (expense.status === 'CANCELLED') throw new BusinessError('El gasto operativo ya se encuentra anulado', 409, 'EXPENSE_NOT_CANCELLABLE');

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
