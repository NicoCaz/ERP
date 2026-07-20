import { Injectable } from '@nestjs/common';
import { Prisma } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import {
  CreditLimitExceededException,
  ClientHasNoCreditException,
  ClientNotFoundException,
} from './exceptions/client.exceptions';

@Injectable()
export class LedgerService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Carga una deuda al cliente (al crear un pedido a cuenta corriente).
   */
  async charge(
    tx: Prisma.TransactionClient,
    clientId: string,
    amount: Prisma.Decimal,
    orderId?: string,
  ) {
    // 1. Lock del cliente: serializa todas las escrituras al ledger
    await tx.$executeRawUnsafe('SELECT id FROM "Client" WHERE id = $1 FOR UPDATE', clientId);

    const client = await tx.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    // 2. Obtener el saldo actual
    const lastTransaction = await tx.accountTransaction.findFirst({
      where: { clientId },
      orderBy: { seq: 'desc' },
    });

    const currentBalance = lastTransaction?.balance ?? new Prisma.Decimal(0);
    const newBalance = currentBalance.add(amount);

    // 3. Verificar límite de crédito
    if (!client.unlimitedCredit && newBalance.gt(client.creditLimit)) {
      throw new CreditLimitExceededException(clientId, client.creditLimit, newBalance);
    }

    // 4. Crear transacción
    return tx.accountTransaction.create({
      data: {
        clientId,
        type: 'CHARGE',
        amount,
        balance: newBalance,
        description: 'Cargo por pedido',
        orderId,
      },
    });
  }

  /**
   * Registra un pago del cliente (reduce deuda).
   */
  async payment(
    tx: Prisma.TransactionClient,
    clientId: string,
    amount: Prisma.Decimal,
    description?: string,
  ) {
    await tx.$executeRawUnsafe('SELECT id FROM "Client" WHERE id = $1 FOR UPDATE', clientId);
    const client = await tx.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    const lastTransaction = await tx.accountTransaction.findFirst({
      where: { clientId },
      orderBy: { seq: 'desc' },
    });
    const currentBalance = lastTransaction?.balance ?? new Prisma.Decimal(0);
    const newBalance = currentBalance.sub(amount);

    if (newBalance.lt(0) && !client.unlimitedCredit && client.creditLimit.equals(0)) {
      throw new ClientHasNoCreditException();
    }

    return tx.accountTransaction.create({
      data: {
        clientId,
        type: 'PAYMENT',
        amount: amount.negated(),
        balance: newBalance,
        description: description || 'Pago de cuenta corriente',
      },
    });
  }

  /**
   * Registra una nota de crédito (reduce la deuda, similar a un pago).
   */
  async creditNote(
    tx: Prisma.TransactionClient,
    clientId: string,
    amount: Prisma.Decimal,
    orderId?: string | null,
    description?: string,
  ) {
    await tx.$executeRawUnsafe('SELECT id FROM "Client" WHERE id = $1 FOR UPDATE', clientId);
    const client = await tx.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    const lastTransaction = await tx.accountTransaction.findFirst({
      where: { clientId },
      orderBy: { seq: 'desc' },
    });
    const currentBalance = lastTransaction?.balance ?? new Prisma.Decimal(0);
    const newBalance = currentBalance.sub(amount);

    return tx.accountTransaction.create({
      data: {
        clientId,
        type: 'CREDIT_NOTE',
        amount: amount.negated(),
        balance: newBalance,
        description: description || 'Nota de crédito por cancelación',
        orderId,
      },
    });
  }

  /**
   * Ajuste manual de saldo.
   */
  async adjustment(
    tx: Prisma.TransactionClient,
    clientId: string,
    amount: Prisma.Decimal,
    description: string,
  ) {
    await tx.$executeRawUnsafe('SELECT id FROM "Client" WHERE id = $1 FOR UPDATE', clientId);
    const client = await tx.client.findUnique({ where: { id: clientId } });
    if (!client) throw new ClientNotFoundException();

    const lastTransaction = await tx.accountTransaction.findFirst({
      where: { clientId },
      orderBy: { seq: 'desc' },
    });
    const currentBalance = lastTransaction?.balance ?? new Prisma.Decimal(0);
    const newBalance = currentBalance.add(amount);

    if (newBalance.lt(0) && !client.unlimitedCredit && client.creditLimit.equals(0)) {
      throw new ClientHasNoCreditException();
    }
    
    if (amount.gt(0) && !client.unlimitedCredit && newBalance.gt(client.creditLimit)) {
        throw new CreditLimitExceededException(clientId, client.creditLimit, newBalance);
    }

    return tx.accountTransaction.create({
      data: {
        clientId,
        type: 'ADJUSTMENT',
        amount,
        balance: newBalance,
        description,
      },
    });
  }

  async getBalance(clientId: string): Promise<Prisma.Decimal> {
    const lastTransaction = await this.db.accountTransaction.findFirst({
      where: { clientId },
      orderBy: { seq: 'desc' },
    });
    return lastTransaction?.balance ?? new Prisma.Decimal(0);
  }

  async checkCreditLimit(clientId: string, amount: Prisma.Decimal): Promise<boolean> {
    const client = await this.db.client.findUnique({ where: { id: clientId } });
    if (!client) return false;
    if (client.unlimitedCredit) return true;
    if (client.creditLimit.equals(0)) return false;

    const balance = await this.getBalance(clientId);
    return balance.add(amount).lte(client.creditLimit);
  }

  async getTransactions(
    clientId: string,
    filters: { page?: number; limit?: number; from?: string; to?: string; type?: string }
  ) {
    const { page = 1, limit = 50, from, to, type } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.AccountTransactionWhereInput = { clientId };
    if (type) where.type = type as any;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = new Date(to);
    }

    const [data, total] = await Promise.all([
      this.db.accountTransaction.findMany({
        where,
        skip,
        take: limit,
        orderBy: { seq: 'desc' },
      }),
      this.db.accountTransaction.count({ where }),
    ]);

    return { data, total, page, limit };
  }
}
