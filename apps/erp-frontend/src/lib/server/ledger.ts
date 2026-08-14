import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import type { PgTransaction } from 'drizzle-orm/pg-core';
import { db, schema, type DB } from './db';
import { BusinessError } from './catalog';

export const ClientNotFoundError = () =>
  new BusinessError('Cliente no encontrado', 404, 'CLIENT_NOT_FOUND');

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

async function lockClient(tx: Tx, clientId: string) {
  await tx.execute(sql`SELECT id FROM "Client" WHERE id = ${clientId} FOR UPDATE`);
  const client = await tx.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
  if (!client) throw ClientNotFoundError();
  return client;
}

async function lastBalance(tx: Tx, clientId: string): Promise<number> {
  const last = await tx.query.accountTransactions.findFirst({
    where: eq(schema.accountTransactions.clientId, clientId),
    orderBy: desc(schema.accountTransactions.seq),
  });
  return last ? Number(last.balance) : 0;
}

export const ledgerService = {
  /** Carga una deuda al cliente (al crear un pedido a cuenta corriente). Must run inside a db.transaction. */
  async charge(tx: Tx, clientId: string, amount: number, orderId?: string) {
    await lockClient(tx, clientId);
    const newBalance = (await lastBalance(tx, clientId)) + amount;
    const [row] = await tx
      .insert(schema.accountTransactions)
      .values({
        clientId,
        type: 'CHARGE',
        amount: String(amount),
        balance: String(newBalance),
        description: 'Cargo por pedido',
        orderId,
      })
      .returning();
    return row;
  },

  /** Registra un pago del cliente (reduce deuda). */
  async payment(tx: Tx, clientId: string, amount: number, description?: string) {
    await lockClient(tx, clientId);
    const newBalance = (await lastBalance(tx, clientId)) - amount;
    const [row] = await tx
      .insert(schema.accountTransactions)
      .values({
        clientId,
        type: 'PAYMENT',
        amount: String(-amount),
        balance: String(newBalance),
        description: description || 'Pago de cuenta corriente',
      })
      .returning();
    return row;
  },

  /** Nota de crédito (reduce deuda, ej. al cancelar un pedido). */
  async creditNote(tx: Tx, clientId: string, amount: number, orderId?: string | null, description?: string) {
    await lockClient(tx, clientId);
    const newBalance = (await lastBalance(tx, clientId)) - amount;
    const [row] = await tx
      .insert(schema.accountTransactions)
      .values({
        clientId,
        type: 'CREDIT_NOTE',
        amount: String(-amount),
        balance: String(newBalance),
        description: description || 'Nota de crédito por cancelación',
        orderId: orderId ?? undefined,
      })
      .returning();
    return row;
  },

  /** Ajuste manual de saldo. */
  async adjustment(tx: Tx, clientId: string, amount: number, description: string) {
    await lockClient(tx, clientId);
    const newBalance = (await lastBalance(tx, clientId)) + amount;
    const [row] = await tx
      .insert(schema.accountTransactions)
      .values({
        clientId,
        type: 'ADJUSTMENT',
        amount: String(amount),
        balance: String(newBalance),
        description,
      })
      .returning();
    return row;
  },

  async getBalance(clientId: string): Promise<number> {
    const last = await db.query.accountTransactions.findFirst({
      where: eq(schema.accountTransactions.clientId, clientId),
      orderBy: desc(schema.accountTransactions.seq),
    });
    return last ? Number(last.balance) : 0;
  },

  async getTransactions(
    clientId: string,
    filters: { page?: number; limit?: number; from?: string; to?: string; type?: string } = {},
  ) {
    const { page = 1, limit = 50, from, to, type } = filters;
    const offset = (page - 1) * limit;

    const conditions = [eq(schema.accountTransactions.clientId, clientId)];
    if (type) conditions.push(eq(schema.accountTransactions.type, type as any));
    if (from) conditions.push(gte(schema.accountTransactions.createdAt, new Date(from)));
    if (to) conditions.push(lte(schema.accountTransactions.createdAt, endOfDay(to)));
    const where = and(...conditions);

    const data = await db.query.accountTransactions.findMany({
      where,
      orderBy: desc(schema.accountTransactions.seq),
      limit,
      offset,
    });
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.accountTransactions)
      .where(where);

    return { data, total, page, limit };
  },
};
