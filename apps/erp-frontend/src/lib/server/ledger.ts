import { and, asc, desc, eq, ilike, inArray, isNull, ne, or, sql } from 'drizzle-orm';
import { db, schema, type DB, type Tx } from './db';
import { BusinessError } from './catalog';
import { toCents } from '$lib/checkout-guards';
import { MAX_CASH_AMOUNT } from '$lib/cash-session-guards';
import {
  CONSUMIDOR_FINAL_CUIT,
  isEligibleDebtClient,
  matchesDebtCollectionReplay,
  validateDebtCollectionAmount,
  type DebtPaymentMethod,
} from '$lib/pos-debt';
import { round2 } from '$lib/utils';

export const ClientNotFoundError = () =>
  new BusinessError('Cliente no encontrado', 404, 'CLIENT_NOT_FOUND');

export const DebtIdempotencyConflictError = () =>
  new BusinessError(
    'Esta clave de operación ya fue usada para otro cobro distinto. Revisá el saldo del cliente antes de reintentar.',
    409,
    'IDEMPOTENCY_CONFLICT',
  );

export async function lockClient(tx: Tx, clientId: string) {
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

async function findByClientRequestId(q: DB | Tx, clientRequestId: string) {
  return q.query.accountTransactions.findFirst({
    where: eq(schema.accountTransactions.clientRequestId, clientRequestId),
    with: { cashSession: { columns: { channel: true, cajaNumber: true } } },
  });
}

/** Operador, sesión e idempotencia opcionales que quedan en el historial auditado. */
export type EntryMeta = {
  userId?: string | null;
  cashSessionId?: string | null;
  clientRequestId?: string | null;
  importKey?: string | null;
  createdAt?: Date;
};

/** Lock del cliente → saldo anterior → asiento con el saldo nuevo. `delta` > 0 suma deuda. */
export async function post(
  tx: Tx,
  clientId: string,
  type: (typeof schema.transactionTypeEnum.enumValues)[number],
  delta: number,
  description: string,
  orderId?: string | null,
  meta: EntryMeta = {},
) {
  await lockClient(tx, clientId);
  const deltaCents = toCents(delta);
  const newBalance = (toCents(await lastBalance(tx, clientId)) + deltaCents) / 100;
  // numeric(12,2): avisar con un mensaje claro en vez de un error de desborde de la base.
  if (Math.abs(newBalance) > MAX_CASH_AMOUNT) {
    throw new BusinessError('El saldo resultante supera el máximo permitido.', 400, 'BALANCE_OUT_OF_RANGE');
  }
  const [row] = await tx
    .insert(schema.accountTransactions)
    .values({
      clientId,
      type,
      amount: (deltaCents / 100).toFixed(2),
      balance: newBalance.toFixed(2),
      description,
      orderId: orderId ?? undefined,
      ...meta,
    })
    .returning();
  return row;
}

const paid = schema.accountTransactions;
/** Cobros de deuda separados por medio: solo `cash` entra en el efectivo esperado de la caja. */
export const debtCollectedSums = {
  cash: sql<string>`coalesce(sum(-${paid.amount}) filter (where ${paid.paymentMethod} is distinct from 'QR'), 0)`,
  qr: sql<string>`coalesce(sum(-${paid.amount}) filter (where ${paid.paymentMethod} = 'QR'), 0)`,
};

export const ledgerService = {
  /** Carga una deuda al cliente (al crear un pedido a cuenta corriente). Must run inside a db.transaction. */
  async charge(tx: Tx, clientId: string, amount: number, orderId?: string, meta?: EntryMeta) {
    return post(tx, clientId, 'CHARGE', amount, 'Cargo por pedido', orderId, meta);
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

  findByClientRequestId,

  /** Deudas de cuenta corriente cobradas dentro de una sesión de caja, por medio de pago. */
  async getSessionDebtCollected(q: DB | Tx, sessionId: string): Promise<{ cash: number; qr: number }> {
    const [row] = await q
      .select(debtCollectedSums)
      .from(schema.accountTransactions)
      .where(
        and(
          eq(schema.accountTransactions.cashSessionId, sessionId),
          eq(schema.accountTransactions.type, 'PAYMENT'),
        ),
      );
    return { cash: round2(Number(row?.cash ?? 0)), qr: round2(Number(row?.qr ?? 0)) };
  },

  /**
   * Clientes habilitados para cuenta corriente en Caja Local (activos, sin Consumidor Final).
   * Con búsqueda (`q`): incluye saldos en 0; sin búsqueda: solo clientes con deuda pendiente.
   */
  async listEligibleDebts(query = ''): Promise<Array<{ id: string; name: string; balance: number }>> {
    const term = query.trim();
    const eligible = and(
      eq(schema.clients.isActive, true),
      or(isNull(schema.clients.cuit), ne(schema.clients.cuit, CONSUMIDOR_FINAL_CUIT)),
    );
    const at = schema.accountTransactions;

    if (term.length > 0) {
      const matched = await db.query.clients.findMany({
        where: and(
          eligible,
          or(
            ilike(schema.clients.name, `%${term}%`),
            ilike(schema.clients.alias, `%${term}%`),
            ilike(schema.clients.businessName, `%${term}%`),
            ilike(schema.clients.cuit, `%${term}%`),
          ),
        ),
        columns: { id: true, name: true },
        orderBy: (c, o) => [o.asc(c.name), o.asc(c.id)],
        limit: 30,
      });
      if (matched.length === 0) return [];
      const ids = matched.map((c) => c.id);
      const latest = await db
        .selectDistinctOn([at.clientId], { clientId: at.clientId, balance: at.balance })
        .from(at)
        .where(inArray(at.clientId, ids))
        .orderBy(at.clientId, desc(at.seq));
      const balances = new Map(latest.map((r) => [r.clientId, round2(Number(r.balance))]));
      return matched.map((c) => ({ id: c.id, name: c.name, balance: balances.get(c.id) ?? 0 }));
    }

    const latestBalances = db
      .selectDistinctOn([at.clientId], { clientId: at.clientId, balance: at.balance })
      .from(at)
      .orderBy(at.clientId, desc(at.seq))
      .as('latest_balances');

    const rows = await db
      .select({
        id: schema.clients.id,
        name: schema.clients.name,
        balance: latestBalances.balance,
      })
      .from(schema.clients)
      .innerJoin(latestBalances, eq(schema.clients.id, latestBalances.clientId))
      .where(and(eligible, sql`${latestBalances.balance} > 0`))
      .orderBy(desc(latestBalances.balance), asc(schema.clients.name), asc(schema.clients.id))
      .limit(50);

    return rows.map((r) => ({ id: r.id, name: r.name, balance: round2(Number(r.balance)) }));
  },

  /**
   * Registra un cobro de deuda (efectivo o QR) vinculado a sesión de caja, operador e idempotencia.
   * Debe correr dentro de una transacción que ya bloqueó la CashSession (orden: CashSession -> Client).
   */
  async collectDebtTx(
    tx: Tx,
    input: {
      clientId: string;
      amount: number;
      sessionId: string;
      cajaNumber: number;
      userId: string;
      clientRequestId: string;
      method: DebtPaymentMethod;
    },
  ): Promise<{ balance: number }> {
    const client = await lockClient(tx, input.clientId);
    if (!isEligibleDebtClient(client)) {
      throw new BusinessError(
        'El cliente no está habilitado para cobros de cuenta corriente.',
        400,
        'INVALID_DEBT_CLIENT',
      );
    }

    // Re-check bajo lock de cliente: un reintento concurrente que perdió la carrera
    // devuelve el saldo ya registrado en vez de fallar por sobrepago.
    const existing = await findByClientRequestId(tx, input.clientRequestId);
    if (existing) {
      if (!matchesDebtCollectionReplay(existing, input)) throw DebtIdempotencyConflictError();
      return { balance: round2(Number(existing.balance)) };
    }

    const currentBalance = await lastBalance(tx, input.clientId);
    const check = validateDebtCollectionAmount(input.amount, currentBalance);
    if (!check.ok) throw new BusinessError(check.message, check.status, check.code);

    const [row] = await tx
      .insert(schema.accountTransactions)
      .values({
        clientId: input.clientId,
        type: 'PAYMENT',
        amount: (-check.amountCents / 100).toFixed(2),
        balance: check.nextBalance.toFixed(2),
        createdAt: new Date(),
        description: `Cobro de deuda ${input.method === 'QR' ? 'con QR' : 'en efectivo'} (Caja ${input.cajaNumber})`,
        paymentMethod: input.method,
        cashSessionId: input.sessionId,
        userId: input.userId,
        clientRequestId: input.clientRequestId,
      })
      .returning();

    return { balance: round2(Number(row.balance)) };
  },
};
