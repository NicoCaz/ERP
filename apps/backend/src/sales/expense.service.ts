import { Injectable } from '@nestjs/common';
import { ExpenseStatus, Prisma } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { CreateExpenseDto } from './dto/create-expense.dto';
import { ExpenseNotFoundException, ExpenseNotCancellableException } from './exceptions/sales.exceptions';

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

@Injectable()
export class ExpenseService {
  constructor(private readonly db: DatabaseService) {}

  async create(dto: CreateExpenseDto) {
    return this.db.expense.create({
      data: {
        category: dto.category,
        amount: dto.amount,
        description: dto.description,
        date: dto.date ? new Date(dto.date) : new Date(),
        status: ExpenseStatus.ACTIVE,
      },
    });
  }

  async findAll(filters: { page?: number; limit?: number; category?: string; from?: string; to?: string; status?: string }) {
    const { page = 1, limit = 50, category, from, to, status } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.ExpenseWhereInput = {};
    if (category) where.category = category as any;
    if (status) where.status = status as any;
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) where.date.lte = endOfDay(to);
    }

    const [data, total] = await Promise.all([
      this.db.expense.findMany({
        where,
        skip,
        take: limit,
        orderBy: { date: 'desc' },
      }),
      this.db.expense.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async cancel(id: string) {
    const expense = await this.db.expense.findUnique({ where: { id } });
    if (!expense) throw new ExpenseNotFoundException();
    if (expense.status === ExpenseStatus.CANCELLED) {
      throw new ExpenseNotCancellableException();
    }

    return this.db.expense.update({
      where: { id },
      data: { status: ExpenseStatus.CANCELLED },
    });
  }
}
