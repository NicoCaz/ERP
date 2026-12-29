import { and, eq, inArray, sql } from 'drizzle-orm';
import { db, schema, type DB, type Tx } from './db';
import { BusinessError } from './catalog';
import { ClientNotFoundError, lockClient, post } from './ledger';
import { CashSessionAlreadyClosedError, CashSessionMismatchError, lockOpenSession, NoCashSessionOpenError } from './cash-session';
import { isUniqueConstraintViolation } from '$lib/cash-session-guards';
import { isUuid } from '$lib/checkout-guards';
import { CONSUMIDOR_FINAL_CUIT, isEligibleDebtClient } from '$lib/pos-debt';
import { round2 } from '$lib/utils';
import {
  serializeDebtorOrder,
  type ContainerBalance,
  type ContainerKind,
  type Debtor,
  type DebtorAction,
  type DebtorDetail,
  type DebtorEvent,
  type DebtorTicketSettings,
} from '$lib/deudores';
import { fingerprintOf, ledgerEntryOf, statusNote } from './deudores-rules';

export type Register = { sessionId: string; cajaNumber: number };

const ConflictError = () =>
  new BusinessError(
    'Esta clave de operación ya se usó para otra operación distinta. Revisá la cuenta antes de reintentar.',
    409,
    'IDEMPOTENCY_CONFLICT',
  );
const ImportConflictError = () =>
  new BusinessError('Esa fila ya fue importada con otros datos. No se volvió a registrar.', 409, 'IMPORT_CONFLICT');
const IDEMPOTENCY_KEYS = [
  'Client_clientRequestId_key',
  'AccountTransaction_clientRequestId_key',
  'AccountTransaction_importKey_key',
  'ContainerMovement_clientRequestId_key',
  'ContainerMovement_importKey_key',
  'DebtorRequest_pkey',
  'DebtorRequest_importKey_key',
];

const norm = (v: string | null | undefined) => (v ?? '').trim().toLowerCase();

/**
 * Devuelve el cliente de una operación ya registrada con la misma clave, o null si es nueva.
 * Solo un reintento con huella idéntica es replay; la huella se guarda al aplicar y no cambia
 * aunque después cambie el estado del cliente. Una clave usada por otro flujo (cobro en caja) es conflicto.
 */
async function findReplay(q: DB | Tx, a: DebtorAction): Promise<string | null> {
  const fingerprint = fingerprintOf(a);
  const dr = schema.debtorRequests;
  if (a.action === 'IMPORT') {
    const [byKey] = await q.select().from(dr).where(eq(dr.importKey, a.importKey));
    if (byKey) {
      if (byKey.fingerprint !== fingerprint) throw ImportConflictError();
      return byKey.clientId;
    }
  }
  const key = a.clientRequestId;
  const [request] = await q.select().from(dr).where(eq(dr.clientRequestId, key));
  if (request) {
    if (request.fingerprint !== fingerprint) throw ConflictError();
    return request.clientId;
  }
  const [foreign] = await q.execute<{ found: number }>(sql`
    SELECT 1 AS found FROM "AccountTransaction" WHERE "clientRequestId" = ${key}
    UNION ALL SELECT 1 FROM "ContainerMovement" WHERE "clientRequestId" = ${key}
    UNION ALL SELECT 1 FROM "Client" WHERE "clientRequestId" = ${key}
    LIMIT 1`);
  if (foreign) throw ConflictError();
  return null;
}

/** Caja: la sesión indicada debe ser la abierta de esa caja local. Lock compartido, igual que ventas. */
async function lockRegister(tx: Tx, register: Register) {
  const session = await lockOpenSession(tx, 'LOCAL', register.cajaNumber, 'share');
  if (session?.id === register.sessionId) return session.id;
  const [previous] = await tx
    .select({ status: schema.cashSessions.status })
    .from(schema.cashSessions)
    .where(eq(schema.cashSessions.id, register.sessionId));
  if (previous?.status === 'CLOSED') throw CashSessionAlreadyClosedError();
  if (!session) throw NoCashSessionOpenError();
  throw CashSessionMismatchError('registrar la operación');
}

async function lockDebtor(tx: Tx, clientId: string) {
  const client = await lockClient(tx, clientId);
  if (!isEligibleDebtClient(client)) {
    throw new BusinessError('El cliente no está habilitado para cuenta corriente.', 400, 'INVALID_DEBT_CLIENT');
  }
  return client;
}

async function createClient(
  tx: Tx,
  a: Extract<DebtorAction, { action: 'CREATE' }>,
  now: Date,
): Promise<{ clientId: string; replayed: boolean }> {
  // ponytail: lock global de altas; alcanza para el volumen de un local, por nombre si algún día pesa.
  await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext('deudores:create'))`);
  // Re-check bajo lock: el reintento concurrente con la misma clave devuelve el alta ya hecha.
  const replay = await findReplay(tx, a);
  if (replay) return { clientId: replay, replayed: true };
  const [duplicate] = await tx
    .select({ id: schema.clients.id })
    .from(schema.clients)
    .where(
      and(
        eq(schema.clients.isActive, true),
        sql`lower(trim(${schema.clients.name})) = ${norm(a.name)}`,
        sql`lower(trim(coalesce(${schema.clients.alias}, ''))) = ${norm(a.alias)}`,
      ),
    )
    .limit(1);
  if (duplicate) {
    throw new BusinessError(
      'Ya existe un cliente con ese nombre y alias. Buscalo en la lista o agregá un alias distinto.',
      409,
      'DUPLICATE_CLIENT',
    );
  }
  const [tier] = await tx
    .select({ id: schema.priceTiers.id })
    .from(schema.priceTiers)
    .where(eq(schema.priceTiers.isActive, true))
    .orderBy(sql`${schema.priceTiers.isDefault} DESC`, schema.priceTiers.name)
    .limit(1);
  if (!tier) throw new BusinessError('No hay una lista de precios activa.', 500, 'PRICE_TIER_NOT_FOUND');
  const [row] = await tx
    .insert(schema.clients)
    .values({
      name: a.name.trim(),
      alias: a.alias?.trim() || null,
      phone: a.phone?.trim() || null,
      priceTierId: tier.id,
      clientRequestId: a.clientRequestId,
      createdAt: now,
      updatedAt: now,
    })
    .returning({ id: schema.clients.id });
  return { clientId: row.id, replayed: false };
}

async function apply(
  tx: Tx,
  userId: string,
  a: DebtorAction,
  cashSessionId: string | null,
): Promise<{ clientId: string; replayed: boolean }> {
  const now = new Date();
  if (a.action === 'CREATE') return createClient(tx, a, now);

  await lockDebtor(tx, a.clientId);
  // Re-check bajo lock del cliente: el reintento concurrente que perdió la carrera devuelve lo ya hecho.
  const replay = await findReplay(tx, a);
  if (replay) return { clientId: replay, replayed: true };

  const meta = { userId, cashSessionId, clientRequestId: a.clientRequestId, createdAt: now };
  const entry = ledgerEntryOf(a);
  if (entry) {
    const note = a.action === 'STATUS' ? statusNote(a) : a.note.trim();
    const importKey = a.action === 'IMPORT' ? a.importKey.trim() : null;
    await post(tx, a.clientId, entry.type, entry.cents / 100, note, null, { ...meta, importKey });
  }

  const container = a.action === 'CONTAINER' || a.action === 'IMPORT' ? a.container : undefined;
  if (container) {
    await tx.insert(schema.containerMovements).values({
      clientId: a.clientId,
      kind: container.kind,
      label: container.label.trim(),
      quantity: container.quantity,
      note: a.note.trim(),
      ...meta,
      importKey: a.action === 'IMPORT' ? a.importKey.trim() : null,
      updatedAt: now,
    });
  }

  const status =
    a.action === 'STATUS'
      ? { uncollectible: a.uncollectible, dueDate: a.dueDate }
      : a.action === 'CHARGE' && a.dueDate
        ? { dueDate: a.dueDate }
        : a.action === 'IMPORT' && a.uncollectible
          ? { uncollectible: true }
          : null;
  if (status) {
    await tx.update(schema.clients).set({ ...status, updatedAt: now }).where(eq(schema.clients.id, a.clientId));
  }
  return { clientId: a.clientId, replayed: false };
}

type DebtorRow = {
  id: string;
  name: string;
  alias: string | null;
  phone: string | null;
  balance: string | null;
  dueDate: string | null;
  uncollectible: boolean;
};

async function withContainers(rows: DebtorRow[]): Promise<Debtor[]> {
  if (rows.length === 0) return [];
  const ids = rows.map((r) => r.id);
  const totals = await db
    .select({
      clientId: schema.containerMovements.clientId,
      kind: schema.containerMovements.kind,
      label: schema.containerMovements.label,
      quantity: sql<number>`sum(${schema.containerMovements.quantity})::int`,
    })
    .from(schema.containerMovements)
    .where(inArray(schema.containerMovements.clientId, ids))
    .groupBy(schema.containerMovements.clientId, schema.containerMovements.kind, schema.containerMovements.label)
    .having(sql`sum(${schema.containerMovements.quantity}) <> 0`)
    .orderBy(schema.containerMovements.kind, schema.containerMovements.label);
  const byClient = new Map<string, ContainerBalance[]>();
  for (const t of totals) {
    const list = byClient.get(t.clientId) ?? [];
    list.push({ kind: t.kind as ContainerKind, label: t.label, quantity: Number(t.quantity) });
    byClient.set(t.clientId, list);
  }
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    alias: r.alias,
    phone: r.phone,
    balance: round2(Number(r.balance ?? 0)),
    dueDate: r.dueDate,
    uncollectible: r.uncollectible,
    containers: byClient.get(r.id) ?? [],
  }));
}

const DEBTOR_SELECT = sql`
  SELECT c."id", c."name", c."alias", c."phone", c."dueDate"::text AS "dueDate", c."uncollectible", b."balance"
  FROM "Client" c
  LEFT JOIN LATERAL (
    SELECT t."balance" FROM "AccountTransaction" t WHERE t."clientId" = c."id" ORDER BY t."seq" DESC LIMIT 1
  ) b ON true
  WHERE c."isActive" AND c."cuit" IS DISTINCT FROM ${CONSUMIDOR_FINAL_CUIT}`;

export const debtorService = {
  /**
   * Sin búsqueda: clientes identificados activos con saldo, envases o estado cargado.
   * Con búsqueda: cualquier cliente identificado activo que coincida (nombre, alias, razón social, CUIT o teléfono).
   */
  async list(query = ''): Promise<Debtor[]> {
    const term = query.trim().slice(0, 80);
    const rows = term
      ? await db.execute<DebtorRow>(sql`${DEBTOR_SELECT}
          AND (c."name" ILIKE ${`%${term}%`} OR c."alias" ILIKE ${`%${term}%`} OR c."businessName" ILIKE ${`%${term}%`}
            OR c."cuit" ILIKE ${`%${term}%`} OR c."phone" ILIKE ${`%${term}%`})
          ORDER BY c."name", c."id" LIMIT 50`)
      : // ponytail: lista completa sin paginar; alcanza para la cartera de un local, paginar si crece.
        await db.execute<DebtorRow>(sql`${DEBTOR_SELECT}
          AND (coalesce(b."balance", 0) <> 0 OR c."uncollectible" OR c."dueDate" IS NOT NULL
            OR EXISTS (SELECT 1 FROM "ContainerMovement" m WHERE m."clientId" = c."id"
              GROUP BY m."kind", m."label" HAVING sum(m."quantity") <> 0))
          ORDER BY coalesce(b."balance", 0) DESC, c."name", c."id"`);
    return withContainers([...rows]);
  },

  async detail(clientId: string): Promise<DebtorDetail> {
    if (!isUuid(clientId)) throw ClientNotFoundError();
    const [row] = await db.execute<DebtorRow>(sql`${DEBTOR_SELECT} AND c."id" = ${clientId}`);
    if (!row) throw ClientNotFoundError();
    const [client] = await withContainers([row]);

    const [money, containers, settingsRow] = await Promise.all([
      db.query.accountTransactions.findMany({
        where: eq(schema.accountTransactions.clientId, clientId),
        with: {
          user: { columns: { username: true } },
          cashSession: { columns: { cajaNumber: true } },
          order: {
            columns: { id: true, orderNumber: true, total: true, channel: true, status: true, createdAt: true },
            with: {
              items: {
                columns: {
                  id: true,
                  productId: true,
                  quantity: true,
                  listPrice: true,
                  unitPrice: true,
                  unitSurcharge: true,
                  surchargeReason: true,
                  subtotal: true,
                  description: true,
                },
                with: { product: { columns: { name: true, sku: true, barcode: true } } },
              },
              payments: { columns: { id: true, method: true, amount: true, surcharge: true } },
              invoices: {
                columns: {
                  id: true,
                  status: true,
                  puntoDeVenta: true,
                  numero: true,
                  cae: true,
                  caeVto: true,
                  isMock: true,
                  arcaErrorMsg: true,
                },
              },
            },
          },
        },
      }),
      db.query.containerMovements.findMany({
        where: eq(schema.containerMovements.clientId, clientId),
        with: { user: { columns: { username: true } }, cashSession: { columns: { cajaNumber: true } } },
      }),
      db.query.settings.findFirst({
        columns: { businessName: true, address: true, phone: true, ticketFooter: true },
      }),
    ]);
    const settings: DebtorTicketSettings = {
      businessName: settingsRow?.businessName ?? 'Sede de Bebidas',
      address: settingsRow?.address ?? null,
      phone: settingsRow?.phone ?? null,
      ticketFooter: settingsRow?.ticketFooter ?? null,
    };
    const events: Array<DebtorEvent & { at: number }> = [
      ...money.map((t) => ({
        id: t.id,
        at: t.createdAt.getTime(),
        createdAt: t.createdAt.toISOString(),
        operator: t.user?.username ?? null,
        cajaNumber: t.cashSession?.cajaNumber ?? null,
        note: t.description ?? '',
        amount: round2(Number(t.amount)),
        container: null,
        order: t.order ? serializeDebtorOrder(t.order, client.name) : null,
      })),
      ...containers.map((m) => ({
        id: m.id,
        at: m.createdAt.getTime(),
        createdAt: m.createdAt.toISOString(),
        operator: m.user?.username ?? null,
        cajaNumber: m.cashSession?.cajaNumber ?? null,
        note: m.note,
        amount: 0,
        container: { kind: m.kind as ContainerKind, label: m.label, quantity: m.quantity },
        order: null,
      })),
    ];
    events.sort((x, y) => y.at - x.at);
    return { client, settings, history: events.map(({ at: _at, ...e }) => e) };
  },

  /**
   * Registra una acción de deudores. Nunca toca efectivo: los cobros en caja siguen en
   * cashSessionService.collectDebt. Con `register` (Caja Local) exige la sesión abierta de esa caja.
   * Lock order: CashSession (FOR SHARE) -> Client (FOR NO KEY UPDATE), igual que ventas y cobros.
   */
  async act(userId: string, a: DebtorAction, register?: Register): Promise<{ clientId: string }> {
    const replay = await findReplay(db, a);
    if (replay) return { clientId: replay };
    try {
      const clientId = await db.transaction(async (tx: Tx) => {
        const cashSessionId = register ? await lockRegister(tx, register) : null;
        const { clientId, replayed } = await apply(tx, userId, a, cashSessionId);
        if (replayed) return clientId;
        await tx.insert(schema.debtorRequests).values({
          clientRequestId: a.clientRequestId,
          importKey: a.action === 'IMPORT' ? a.importKey : null,
          clientId,
          fingerprint: fingerprintOf(a),
          createdAt: new Date(),
        });
        return clientId;
      });
      return { clientId };
    } catch (err) {
      if (IDEMPOTENCY_KEYS.some((k) => isUniqueConstraintViolation(err, k))) {
        const existing = await findReplay(db, a);
        if (existing) return { clientId: existing };
        throw ConflictError();
      }
      throw err;
    }
  },
};
