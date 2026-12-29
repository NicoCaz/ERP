import { and, desc, eq, gte, lt, ne, sql } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError } from './catalog';
import { DebtIdempotencyConflictError, ledgerService } from './ledger';
import { buildSalaryDescription, normalizeCashEmployeeName } from '$lib/cash-employees';
import { cashEmployeeService } from './cash-employees';
import { isUuid } from '$lib/checkout-guards';
import {
  hasExpectedCashChanged,
  isUniqueConstraintViolation,
  isValidCashAmount,
  isValidReconciliationAmount,
  parseCajaNumber,
} from '$lib/cash-session-guards';
import {
  computeSessionExpectedCash,
  matchesDebtCollectionReplay,
  type DebtCollectionReplayTarget,
  type DebtPaymentMethod,
  type PersistedDebtCollection,
} from '$lib/pos-debt';
import { round2 } from '$lib/utils';
import { computeMovementCashSnapshot } from '$lib/cash-voucher';
import { argentineDayRangeUtc } from '$lib/pos-invoicing';
import { claimSubmitKey } from './submit-key';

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
/**
 * Reads the open session inside `tx` with FOR SHARE (sales: a concurrent close waits for this write)
 * or FOR UPDATE (cash movements and close: they serialize among themselves to compute exact cash).
 */
export async function lockOpenSession(tx: Tx, channel: SalesChannel, cajaNumber: number = 1, mode: 'share' | 'update' = 'share') {
  const [session] = await tx
    .select()
    .from(schema.cashSessions)
    .where(openSessionWhere(channel, cajaNumber))
    .limit(1)
    .for(mode);
  return session;
}
export const CashSessionMismatchError = (action: string) =>
  new BusinessError(`La sesión de caja cambió. Recargá la pantalla antes de ${action}.`, 409, 'CASH_SESSION_MISMATCH');
export const InvalidCashMovementError = (msg: string) =>
  new BusinessError(msg, 400, 'INVALID_CASH_MOVEMENT');
export const CashMovementNotCancellableError = () =>
  new BusinessError('El movimiento ya está anulado o la caja está cerrada.', 409, 'CASH_MOVEMENT_NOT_CANCELLABLE');

const EXPENSE_CATEGORY = { SUPPLIER: 'SUPPLIERS', SALARY: 'SALARIES' } as const satisfies Record<
  Exclude<CashMovementType, 'WITHDRAWAL'>,
  (typeof schema.expenseCategoryEnum.enumValues)[number]
>;

function requireCajaNumber(raw: number | undefined, channel: SalesChannel): number {
  const cajaNumber = parseCajaNumber(raw ?? 1, channel);
  if (cajaNumber === null) throw new BusinessError('Número de caja inválido. Usá una caja del 1 al 4.', 400, 'INVALID_CAJA_NUMBER');
  return cajaNumber;
}

function requireCashAmount(value: number, positive: boolean, code: string, message: string) {
  if (!isValidCashAmount(value, positive)) throw new BusinessError(message, 400, code);
}

/** Cash paid by non-cancelled orders, cash debt collections and active movements of a session, read inside `tx`. */
async function sessionCashTotals(tx: Tx, sessionId: string) {
  const [cashPaid] = await tx
    .select({ total: sql<string>`coalesce(sum(${schema.payments.amount}), 0)` })
    .from(schema.payments)
    .innerJoin(schema.orders, eq(schema.payments.orderId, schema.orders.id))
    .where(
      and(
        eq(schema.orders.cashSessionId, sessionId),
        ne(schema.orders.status, 'CANCELLED'),
        eq(schema.payments.method, 'CASH'),
      ),
    );
  const [activeMoved] = await tx
    .select({ total: sql<string>`coalesce(sum(${schema.cashMovements.amount}), 0)` })
    .from(schema.cashMovements)
    .where(and(eq(schema.cashMovements.cashSessionId, sessionId), eq(schema.cashMovements.status, 'ACTIVE')));
  const { cash: totalDebtCollected } = await ledgerService.getSessionDebtCollected(tx, sessionId);
  return {
    totalCash: Number(cashPaid?.total ?? 0),
    totalDebtCollected,
    totalMoved: Number(activeMoved?.total ?? 0),
  };
}

function replayDebtCollection(
  existing: PersistedDebtCollection,
  target: DebtCollectionReplayTarget,
): { balance: number } {
  if (!matchesDebtCollectionReplay(existing, target)) throw DebtIdempotencyConflictError();
  return { balance: round2(Number(existing.balance)) };
}

async function getActive(channel: SalesChannel, cajaNumber: number = 1) {
  return db.query.cashSessions.findFirst({ where: openSessionWhere(channel, cajaNumber) });
}

export const cashSessionService = {
  getActive,

  async open(userId: string, data: { channel: SalesChannel; openingCash: number; cajaNumber?: number }) {
    const cajaNumber = requireCajaNumber(data.cajaNumber, data.channel);
    requireCashAmount(data.openingCash, false, 'INVALID_OPENING_CASH', 'Ingresá un monto inicial válido (mayor o igual a 0, hasta 2 decimales).');
    const alreadyOpen = () =>
      new BusinessError(`Ya hay una sesión de caja abierta en la Caja ${cajaNumber}. Cerrala antes de abrir otra.`, 409, 'CASH_SESSION_ALREADY_OPEN');
    if (await getActive(data.channel, cajaNumber)) throw alreadyOpen();

    try {
      const [session] = await db
        .insert(schema.cashSessions)
        .values({
          userId,
          channel: data.channel,
          cajaNumber,
          openingCash: String(round2(data.openingCash)),
          status: 'OPEN',
          // Igual que closedAt: el DEFAULT now() de la DB de prod escribe hora AR, no UTC.
          openedAt: new Date(),
        })
        .returning();
      return session;
    } catch (err) {
      // Two terminals opening the same register at once: the partial unique index decides.
      if (isUniqueConstraintViolation(err, 'CashSession_open_channel_caja_key')) throw alreadyOpen();
      throw err;
    }
  },

  async close(
    userId: string,
    data: { closingCash: number; channel: SalesChannel; cajaNumber?: number; sessionId?: string; expectedCash?: number },
  ) {
    const cajaNumber = requireCajaNumber(data.cajaNumber, data.channel);
    requireCashAmount(data.closingCash, false, 'INVALID_CLOSING_CASH', 'Ingresá el efectivo contado: un número mayor o igual a 0, hasta 2 decimales.');

    // Lock order: session row first. Sales hold FOR SHARE on it, so close waits for them.
    return db.transaction(async (tx: Tx) => {
      const locked = await lockOpenSession(tx, data.channel, cajaNumber, 'update');
      if (!locked) {
        if (data.sessionId) {
          const [previous] = await tx
            .select({ status: schema.cashSessions.status })
            .from(schema.cashSessions)
            .where(eq(schema.cashSessions.id, data.sessionId));
          if (previous?.status === 'CLOSED') throw CashSessionAlreadyClosedError();
        }
        throw NoCashSessionOpenError();
      }
      if (data.sessionId && locked.id !== data.sessionId) throw CashSessionMismatchError('cerrar');

      if (data.expectedCash !== undefined) {
        const { totalCash, totalDebtCollected, totalMoved } = await sessionCashTotals(tx, locked.id);
        const serverExpectedCash = computeSessionExpectedCash({
          openingCash: Number(locked.openingCash),
          totalCash,
          totalDebtCollected,
          totalWithdrawn: totalMoved,
        });
        if (hasExpectedCashChanged(serverExpectedCash, data.expectedCash)) {
          throw new BusinessError(
            'Hubo ventas, cobros de deuda o retiros mientras cerrabas la caja. Revisá el nuevo efectivo esperado y volvé a confirmar.',
            409,
            'CASH_SESSION_CHANGED',
          );
        }
      }

      const [updated] = await tx
        .update(schema.cashSessions)
        .set({ status: 'CLOSED', closingCash: String(round2(data.closingCash)), closedAt: new Date(), updatedAt: new Date() })
        .where(and(eq(schema.cashSessions.id, locked.id), eq(schema.cashSessions.status, 'OPEN')))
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
      sessionId?: string;
      submitKey?: string;
    },
  ) {
    if (!schema.cashMovementTypeEnum.enumValues.includes(data.type)) {
      throw InvalidCashMovementError('Tipo inválido. Usá retiro, proveedor o sueldo.');
    }

    if (!isValidCashAmount(data.amount, true)) {
      throw InvalidCashMovementError('El monto debe ser mayor a 0, con hasta 2 decimales.');
    }
    const cajaNumber = requireCajaNumber(data.cajaNumber, data.channel);

    const motivo = data.description?.trim() ?? '';
    if (motivo.length < 3) {
      throw InvalidCashMovementError('Indicá el motivo de la extracción.');
    }

    if (data.type === 'WITHDRAWAL' && (data.payee?.trim().length ?? 0) < 2) {
      throw InvalidCashMovementError('Indicá quién retira el dinero.');
    }

    return db.transaction(async (tx: Tx) => {
      await claimSubmitKey(tx, data.submitKey);
      // FOR UPDATE: concurrent withdrawals on one register serialize, so each voucher's
      // before/after cash is exact. Session row first keeps the lock order of sales and close.
      const session = await lockOpenSession(tx, data.channel, cajaNumber, 'update');
      if (!session) throw NoCashSessionOpenError();
      if (data.sessionId && session.id !== data.sessionId) throw CashSessionMismatchError('registrar el movimiento');

      let salaryPayee: string | null = null;
      if (data.type === 'SALARY') {
        // Read inside the transaction (FOR SHARE) so a concurrent rename cannot split the history.
        const name = normalizeCashEmployeeName(data.payee ?? '');
        const [employee] = name
          ? await tx
              .select({ name: schema.cashEmployees.name })
              .from(schema.cashEmployees)
              .where(and(eq(schema.cashEmployees.isActive, true), sql`lower(${schema.cashEmployees.name}) = lower(${name})`))
              .limit(1)
              .for('share')
          : [];
        if (!employee) throw InvalidCashMovementError('Elegí un empleado activo para registrar el pago.');
        salaryPayee = employee.name;
      }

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

      const { totalCash, totalDebtCollected, totalMoved } = await sessionCashTotals(tx, session.id);
      const snapshot = computeMovementCashSnapshot({
        openingCash: Number(session.openingCash),
        totalCash: round2(totalCash + totalDebtCollected),
        totalActiveWithdrawnAfter: totalMoved,
        movementAmount: data.amount,
      });

      return { ...movement, ...snapshot };
    });
  },

  /**
   * Cobro posterior de deuda (efectivo o QR) dentro de una sesión LOCAL abierta.
   * No crea ninguna Order ni Payment: solo impacta cuenta corriente y, si es efectivo, totalDebtCollected/expectedCash.
   */
  async collectDebt(
    userId: string,
    data: {
      clientId: string;
      amount: number;
      cajaNumber?: number;
      sessionId: string;
      clientRequestId: string;
      method: DebtPaymentMethod;
    },
  ): Promise<{ balance: number }> {
    if (!isUuid(data.clientId)) throw new BusinessError('Elegí un cliente válido.', 400, 'INVALID_CLIENT_ID');
    if (!isUuid(data.sessionId)) throw new BusinessError('Sesión de caja inválida.', 400, 'INVALID_SESSION_ID');
    if (!isUuid(data.clientRequestId)) {
      throw new BusinessError('Clave de operación inválida.', 400, 'INVALID_CLIENT_REQUEST_ID');
    }
    const cajaNumber = requireCajaNumber(data.cajaNumber, 'LOCAL');
    requireCashAmount(
      data.amount,
      true,
      'INVALID_DEBT_PAYMENT_AMOUNT',
      'El importe debe ser mayor a 0, con hasta 2 decimales.',
    );

    const replayTarget: DebtCollectionReplayTarget = {
      clientId: data.clientId,
      amount: data.amount,
      sessionId: data.sessionId,
      cajaNumber,
      method: data.method,
    };

    const preExisting = await ledgerService.findByClientRequestId(db, data.clientRequestId);
    if (preExisting) return replayDebtCollection(preExisting, replayTarget);

    try {
      return await db.transaction(async (tx: Tx) => {
        // Lock order: CashSession (FOR SHARE) -> Client (FOR NO KEY UPDATE), igual que ventas POS.
        const locked = await lockOpenSession(tx, 'LOCAL', cajaNumber, 'share');
        if (!locked) {
          const existing = await ledgerService.findByClientRequestId(tx, data.clientRequestId);
          if (existing) return replayDebtCollection(existing, replayTarget);
          const [previous] = await tx
            .select({ status: schema.cashSessions.status, channel: schema.cashSessions.channel })
            .from(schema.cashSessions)
            .where(eq(schema.cashSessions.id, data.sessionId));
          if (previous && previous.channel !== 'LOCAL') {
            throw new BusinessError('Los cobros de deuda solo se registran en Caja Local.', 400, 'INVALID_CHANNEL');
          }
          if (previous?.status === 'CLOSED') throw CashSessionAlreadyClosedError();
          throw NoCashSessionOpenError();
        }
        if (locked.id !== data.sessionId) {
          const existing = await ledgerService.findByClientRequestId(tx, data.clientRequestId);
          if (existing) return replayDebtCollection(existing, replayTarget);
          throw CashSessionMismatchError('cobrar la deuda');
        }

        return ledgerService.collectDebtTx(tx, {
          clientId: data.clientId,
          amount: data.amount,
          sessionId: locked.id,
          cajaNumber,
          userId,
          clientRequestId: data.clientRequestId,
          method: data.method,
        });
      });
    } catch (err) {
      if (isUniqueConstraintViolation(err, 'AccountTransaction_clientRequestId_key')) {
        const existing = await ledgerService.findByClientRequestId(db, data.clientRequestId);
        if (existing) return replayDebtCollection(existing, replayTarget);
        throw DebtIdempotencyConflictError();
      }
      throw err;
    }
  },

  async cancelMovement(userId: string, movementId: string) {
    if (!isUuid(movementId)) throw new BusinessError('Movimiento de caja no encontrado', 404, 'CASH_MOVEMENT_NOT_FOUND');
    return db.transaction(async (tx: Tx) => {
      // Read the movement's session id unlocked, then lock in the same order as sales and
      // movements (session row first) so a concurrent close waits for this cancel.
      const [ref] = await tx
        .select({ cashSessionId: schema.cashMovements.cashSessionId })
        .from(schema.cashMovements)
        .where(eq(schema.cashMovements.id, movementId));
      if (!ref) throw new BusinessError('Movimiento de caja no encontrado', 404, 'CASH_MOVEMENT_NOT_FOUND');

      // Global lock order: CashSession -> CashMovement -> Expense (same as expenseService.cancel).
      const [session] = await tx
        .select({ status: schema.cashSessions.status })
        .from(schema.cashSessions)
        .where(eq(schema.cashSessions.id, ref.cashSessionId))
        .for('update');
      const [movement] = await tx
        .select()
        .from(schema.cashMovements)
        .where(eq(schema.cashMovements.id, movementId))
        .for('update');
      if (session?.status !== 'OPEN' || movement?.status !== 'ACTIVE') throw CashMovementNotCancellableError();

      if (movement.expenseId) {
        await tx
          .update(schema.expenses)
          .set({ status: 'CANCELLED', updatedAt: new Date() })
          .where(and(eq(schema.expenses.id, movement.expenseId), eq(schema.expenses.status, 'ACTIVE')));
      }

      const [updated] = await tx
        .update(schema.cashMovements)
        .set({ status: 'CANCELLED', updatedAt: new Date() })
        .where(eq(schema.cashMovements.id, movement.id))
        .returning();
      return updated;
    });
  },

  /**
   * Records or updates an admin reconciliation adjustment on a closed cash session
   * without mutating cashier closingCash or cash movements.
   */
  async reconcile(userId: string, data: { sessionId: string; amount: number; note: string }) {
    if (!isUuid(data.sessionId)) {
      throw new BusinessError('Sesión de caja no encontrada.', 404, 'CASH_SESSION_NOT_FOUND');
    }
    if (!isValidReconciliationAmount(data.amount)) {
      throw new BusinessError('Ingresá un monto de ajuste válido (hasta 2 decimales).', 400, 'INVALID_RECONCILIATION_AMOUNT');
    }
    const note = data.note.trim();
    if (note.length < 3 || note.length > 500) {
      throw new BusinessError('Indicá el motivo de la conciliación (entre 3 y 500 caracteres).', 400, 'INVALID_RECONCILIATION_NOTE');
    }

    const normalizedAmount = round2(data.amount);
    const amountStr = String(normalizedAmount === 0 ? 0 : normalizedAmount);

    return db.transaction(async (tx: Tx) => {
      const [session] = await tx
        .select({ id: schema.cashSessions.id, status: schema.cashSessions.status })
        .from(schema.cashSessions)
        .where(eq(schema.cashSessions.id, data.sessionId))
        .for('update');
      if (!session) throw new BusinessError('Sesión de caja no encontrada.', 404, 'CASH_SESSION_NOT_FOUND');
      if (session.status !== 'CLOSED') {
        throw new BusinessError('Solo se pueden conciliar cierres de caja ya cerrados.', 409, 'CASH_SESSION_NOT_CLOSED');
      }

      const now = new Date();
      const [updated] = await tx
        .update(schema.cashSessions)
        .set({
          reconciliationAmount: amountStr,
          reconciliationNote: note,
          reconciledAt: now,
          reconciledByUserId: userId,
          updatedAt: now,
        })
        .where(eq(schema.cashSessions.id, session.id))
        .returning();
      return updated;
    });
  },

  /** Clears a previously recorded admin reconciliation from a closed cash session. */
  async clearReconciliation(sessionId: string) {
    if (!isUuid(sessionId)) {
      throw new BusinessError('Sesión de caja no encontrada.', 404, 'CASH_SESSION_NOT_FOUND');
    }

    return db.transaction(async (tx: Tx) => {
      const [session] = await tx
        .select({ id: schema.cashSessions.id, status: schema.cashSessions.status })
        .from(schema.cashSessions)
        .where(eq(schema.cashSessions.id, sessionId))
        .for('update');
      if (!session) throw new BusinessError('Sesión de caja no encontrada.', 404, 'CASH_SESSION_NOT_FOUND');
      if (session.status !== 'CLOSED') {
        throw new BusinessError('Solo se pueden conciliar cierres de caja ya cerrados.', 409, 'CASH_SESSION_NOT_CLOSED');
      }

      const [updated] = await tx
        .update(schema.cashSessions)
        .set({
          reconciliationAmount: null,
          reconciliationNote: null,
          reconciledAt: null,
          reconciledByUserId: null,
          updatedAt: new Date(),
        })
        .where(eq(schema.cashSessions.id, session.id))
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

    const cm = schema.containerMovements;
    const [movements, activeEmployees, { cash: totalDebtCollected, qr: totalDebtQr }, containerTotals] = await Promise.all([
      db.query.cashMovements.findMany({
        where: eq(schema.cashMovements.cashSessionId, session.id),
        orderBy: desc(schema.cashMovements.createdAt),
      }),
      cashEmployeeService.list({ activeOnly: true }),
      ledgerService.getSessionDebtCollected(db, session.id),
      // Envases prestados (+) y devueltos (-) en la sesión; no son efectivo.
      db
        .select({ kind: cm.kind, label: cm.label, quantity: sql<number>`sum(${cm.quantity})::int` })
        .from(cm)
        .where(eq(cm.cashSessionId, session.id))
        .groupBy(cm.kind, cm.label)
        .having(sql`sum(${cm.quantity}) <> 0`)
        .orderBy(cm.kind, cm.label),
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
      totalDebtCollected,
      totalDebtQr,
      containerMovements: containerTotals.map((c) => ({ ...c, quantity: Number(c.quantity) })),
      totalWithdrawn,
      movements,
      employees: activeEmployees.map((e) => e.name),
      expectedCash: computeSessionExpectedCash({
        openingCash,
        totalCash,
        totalDebtCollected,
        totalWithdrawn,
      }),
    };
  },
};
