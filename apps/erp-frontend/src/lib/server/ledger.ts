import { desc, eq, sql } from 'drizzle-orm';
import { db, schema, type DB, type Tx } from './db';
import { BusinessError } from './catalog';

export const ClientNotFoundError = () =>
  new BusinessError('Cliente no encontrado', 404, 'CLIENT_NOT_FOUND');

async function lockClient(tx: Tx, clientId: string) {
  await tx.execute(sql`SELECT id FROM "Client" WHERE id = ${clientId} FOR NO KEY UPDATE`);
  const client = await tx.query.clients.findFirst({ where: eq(schema.clients.id, clientId) });
  if (!client) throw ClientNotFoundError();
  return client;
}

async function lastBalance(q: DB | Tx, clientId: string): Promise<number> {
  const last = await q.query.accountTransactions.findFirst({
    where: eq(schema.accountTransactions.clientId, clientId),
    orderBy: desc(schema.accountTransactions.seq),
  });
  return last ? Number(last.balance) : 0;
}

/** Lock del cliente → saldo anterior → asiento con el saldo nuevo. `delta` > 0 suma deuda. */
async function post(
  tx: Tx,
  clientId: string,
  type: (typeof schema.transactionTypeEnum.enumValues)[number],
  delta: number,
  description: string,
  orderId?: string | null,
) {
  await lockClient(tx, clientId);
  const newBalance = (await lastBalance(tx, clientId)) + delta;
  const [row] = await tx
    .insert(schema.accountTransactions)
    .values({
      clientId,
      type,
      amount: String(delta),
      balance: String(newBalance),
      description,
      orderId: orderId ?? undefined,
    })
    .returning();
  return row;
}

export const ledgerService = {
  /** Carga una deuda al cliente (al crear un pedido a cuenta corriente). Must run inside a db.transaction. */
  async charge(tx: Tx, clientId: string, amount: number, orderId?: string) {
    return post(tx, clientId, 'CHARGE', amount, 'Cargo por pedido', orderId);
  },

  /** Registra un pago del cliente (reduce deuda). */
  async payment(tx: Tx, clientId: string, amount: number, description?: string) {
    return post(tx, clientId, 'PAYMENT', -amount, description || 'Pago de cuenta corriente');
  },

  /** Nota de crédito (reduce deuda, ej. al cancelar un pedido). */
  async creditNote(tx: Tx, clientId: string, amount: number, orderId?: string | null, description?: string) {
    return post(tx, clientId, 'CREDIT_NOTE', -amount, description || 'Nota de crédito por cancelación', orderId);
  },

  async getBalance(clientId: string): Promise<number> {
    return lastBalance(db, clientId);
  },
};
