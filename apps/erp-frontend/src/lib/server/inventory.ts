import { and, asc, count, desc, eq, gte, ilike, inArray, lt, lte, or, sql, type AnyColumn, type SQL } from 'drizzle-orm';
import { db, schema, type DB, type Tx } from './db';
import { BusinessError, findProductIds, productSearchWhere } from './catalog';
import { estimatedCostSql } from './estimated-cost';
import { round2 } from '$lib/utils';
import { RESTOCK_WINDOW_DAYS, restockEstimate } from '$lib/restock.js';
import { aggregateStockItems, computeAvailableDeduction } from '$lib/stock-deduction';
import { isUuid } from '$lib/checkout-guards';
import { isSamePurchase } from '$lib/purchase';
import { argentineDayRangeUtc } from '$lib/pos-invoicing';
import { claimSubmitKey } from './submit-key';
import { clearCommercialInsightsCache } from './commercial-insights';

/** Supplier typed in a purchase. The invoice reader once saved its own example text: not a supplier. */
const supplierName = (reference: string | null) => {
  const name = reference?.trim() ?? '';
  return name === 'N° Factura - Proveedor' ? '' : name;
};

type MovementType = (typeof schema.movementTypeEnum.enumValues)[number];

export const StockConflictError = (productId: string) =>
  new BusinessError(
    `Conflicto de concurrencia al actualizar stock del producto ${productId}. Por favor, reintente.`,
    409,
    'STOCK_CONFLICT',
  );
export const ProductNotInInventoryError = (productId: string) =>
  new BusinessError(
    `El producto ${productId} no tiene registro en el inventario.`,
    404,
    'PRODUCT_NOT_IN_INVENTORY',
  );

/** Fila de Inventory del producto; undefined si nunca entró stock. */
const get = (q: DB | Tx, productId: string) =>
  q.query.inventory.findFirst({ where: eq(schema.inventory.productId, productId) });

/**
 * Locks the product's Inventory row FOR UPDATE inside `tx`. With `create`, a missing row is
 * first inserted at quantity 0 (ON CONFLICT DO NOTHING, so concurrent creators converge on one row).
 * Callers lock several products in productId order, so two transactions never deadlock.
 */
async function lockInventory(tx: Tx, productId: string, create = false) {
  if (create) {
    await tx.insert(schema.inventory).values({ productId }).onConflictDoNothing({ target: schema.inventory.productId });
  }
  const [row] = await tx.select().from(schema.inventory).where(eq(schema.inventory.productId, productId)).for('update');
  return row;
}

/** Estimated unit cost from the sale prices; null when it cannot be estimated. */
async function getEstimatedCost(tx: Tx, productId: string): Promise<number | null> {
  const [row] = await tx
    .select({ cost: estimatedCostSql(sql`"Product"."id"`) })
    .from(schema.products)
    .where(eq(schema.products.id, productId));
  return row?.cost ? Number(row.cost) : null;
}

/** Sets avgCost and logs a COST_CORRECTION movement. Creates Inventory at qty 0 if missing. Run inside db.transaction. */
async function applyAvgCost(tx: Tx, productId: string, data: { avgCost: number; reason: string }, userId?: string) {
  const product = await tx.query.products.findFirst({
    where: eq(schema.products.id, productId),
    columns: { id: true },
  });
  if (!product) throw ProductNotInInventoryError(productId);
  const inv = await lockInventory(tx, productId, true);

  const updated = await tx
    .update(schema.inventory)
    .set({ avgCost: String(data.avgCost), version: inv.version + 1, updatedAt: new Date() })
    .where(and(eq(schema.inventory.productId, productId), eq(schema.inventory.version, inv.version)))
    .returning();
  if (updated.length === 0) throw StockConflictError(productId);

  await tx.insert(schema.stockMovements).values({
    productId,
    type: 'COST_CORRECTION',
    quantity: 0,
    unitCost: String(data.avgCost),
    reference: data.reason,
    userId,
  });

  return updated[0];
}

export const inventoryService = {
  /**
   * Deducts only known stock (see computeAvailableDeduction): products without an Inventory
   * row or with stock <= 0 are skipped with no SALE movement, and stock never goes negative.
   * Each row is locked FOR UPDATE; items are aggregated and sorted to avoid deadlocks. Run inside db.transaction.
   */
  async decrementStock(
    tx: Tx,
    items: Array<{ productId: string; quantity: number }>,
    reference?: string,
    userId?: string,
  ): Promise<void> {
    // Lowercase ids so mixed-case UUIDs aggregate and sort into the same lock order as everyone else.
    for (const item of aggregateStockItems(items.map((i) => ({ ...i, productId: i.productId.toLowerCase() })))) {
      const inv = await lockInventory(tx, item.productId);
      const deducted = computeAvailableDeduction(inv?.quantity, item.quantity);
      if (!inv || deducted <= 0) continue;

      await tx
        .update(schema.inventory)
        .set({ quantity: inv.quantity - deducted, version: inv.version + 1, updatedAt: new Date() })
        .where(eq(schema.inventory.productId, item.productId));

      await tx.insert(schema.stockMovements).values({
        productId: item.productId,
        type: 'SALE',
        quantity: -deducted,
        unitCost: inv.avgCost,
        reference,
        userId,
      });
    }
  },

  /**
   * Incrementa stock (compra, devolución, producción), recalculando costo promedio ponderado.
   * Rows are created if missing and locked FOR UPDATE in productId order. Run inside db.transaction.
   */
  async incrementStock(
    tx: Tx,
    items: Array<{ productId: string; quantity: number; unitCost?: number }>,
    type: MovementType,
    reference?: string,
    userId?: string,
    receiptId?: string,
  ): Promise<void> {
    // Lowercase ids so mixed-case UUIDs sort into the same lock order as decrementStock.
    const sorted = items
      .map((i) => ({ ...i, productId: i.productId.toLowerCase() }))
      .sort((a, b) => (a.productId < b.productId ? -1 : a.productId > b.productId ? 1 : 0));
    for (const item of sorted) {
      const inv = await lockInventory(tx, item.productId, true);

      let avgCost = Number(inv.avgCost);
      if (item.unitCost !== undefined) {
        const cost = item.unitCost;
        const currentQty = inv.quantity;
        if (currentQty <= 0) {
          avgCost = cost;
        } else {
          // Stock counted without a cost: average with its estimate, never with 0.
          if (!(avgCost > 0)) avgCost = (await getEstimatedCost(tx, item.productId)) ?? cost;
          // WAC = (stockActual * avgCostActual + cantidadComprada * unitCost) / (stockActual + cantidadComprada)
          avgCost = round2((avgCost * currentQty + cost * item.quantity) / (currentQty + item.quantity));
        }
      }

      await tx
        .update(schema.inventory)
        .set({ quantity: inv.quantity + item.quantity, avgCost: String(avgCost), version: inv.version + 1, updatedAt: new Date() })
        .where(eq(schema.inventory.productId, item.productId));

      await tx.insert(schema.stockMovements).values({
        productId: item.productId,
        type,
        quantity: item.quantity,
        unitCost: item.unitCost !== undefined ? String(item.unitCost) : null,
        reference,
        userId,
        receiptId,
      });
    }
  },

  /** Cost to save on a sale: the real average, else the estimate, else 0. */
  async getSaleCost(tx: Tx, productId: string): Promise<number> {
    const avgCost = Number((await get(tx, productId))?.avgCost ?? 0);
    return avgCost > 0 ? avgCost : ((await getEstimatedCost(tx, productId)) ?? 0);
  },

  async setAvgCost(productId: string, data: { avgCost: number; reason: string }, userId?: string) {
    const updated = await db.transaction((tx) => applyAvgCost(tx, productId, data, userId));
    clearCommercialInsightsCache();
    return updated;
  },

  /** Receipt photo for the on-demand viewer; undefined for an unknown or malformed id. */
  async getReceipt(id: string) {
    if (!isUuid(id)) return undefined;
    return db.query.purchaseReceipts.findFirst({
      where: eq(schema.purchaseReceipts.id, id),
      columns: { id: true, reference: true, imageBase64: true },
    });
  },

  async getStock(productId: string): Promise<number> {
    return (await get(db, productId))?.quantity ?? 0;
  },

  async getByProductId(productId: string) {
    return get(db, productId);
  },

  async getRestockSuggestions(now = new Date()) {
    const { orderItems, orders, products, inventory } = schema;
    const since = new Date(now.getTime() - RESTOCK_WINDOW_DAYS * 24 * 60 * 60 * 1000);
    const recentSales = db
      .select({
        productId: orderItems.productId,
        units: sql`sum(${orderItems.quantity})`.as('units'),
        sales: sql`count(distinct ${orderItems.orderId})`.as('sales'),
        lastSale: sql`max(${orders.createdAt})`.as('lastSale'),
      })
      .from(orderItems)
      .innerJoin(orders, eq(orderItems.orderId, orders.id))
      .where(and(
        inArray(orders.status, ['CONFIRMED', 'DELIVERED']),
        gte(orders.createdAt, since),
        lte(orders.createdAt, now),
      ))
      .groupBy(orderItems.productId)
      .as('recentSales');

    const [last, rows] = await Promise.all([inventoryService.getLastPurchases(), db
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        unitLabel: products.unitLabel,
        stock: sql<number>`coalesce(${inventory.quantity}, 0)`,
        /** False when the stock was never loaded (`stock` is then 0, not a real count). */
        counted: sql<boolean>`${inventory.id} is not null`,
        sold: sql`coalesce(${recentSales.units}, 0)`.mapWith(Number),
        sales: sql`coalesce(${recentSales.sales}, 0)`.mapWith(Number),
        /** Sold after the stock reached zero (sales at zero never touch the row): the zero is wrong. */
        soldAtZero: sql<boolean>`coalesce(${inventory.quantity} <= 0 and ${recentSales.lastSale} > ${inventory.updatedAt}, false)`,
      })
      .from(products)
      .leftJoin(inventory, eq(inventory.productId, products.id))
      .leftJoin(recentSales, eq(recentSales.productId, products.id))
      .where(and(eq(products.isActive, true), eq(products.isStockManaged, true)))
      .orderBy(asc(products.name), asc(products.id))]);
    const lastByProduct = new Map(last.map((p) => [p.productId, p]));

    return rows
      .map((row) => ({
        ...row,
        ...restockEstimate(row.sold, row.stock),
        lastSupplier: lastByProduct.get(row.id)?.supplier || null,
        lastCost: Number(lastByProduct.get(row.id)?.unitCost ?? 0) || null,
      }))
      .sort((a, b) => b.suggested - a.suggested);
  },

  async findAll(filters: { search?: string; state?: string; page?: number; limit?: number; order?: string; desc?: boolean } = {}) {
    const { search, state = '', page = 1, limit = 50, order = '', desc: descending = false } = filters;
    const offset = (page - 1) * limit;
    const { products, inventory } = schema;

    // Se lista desde Product, no desde Inventory: la fila de inventario recien nace cuando
    // entra stock, asi que un catalogo sin movimientos no mostraria ni un producto. Los que
    // nunca se cargaron salen con `counted: false`: su stock no es cero, es desconocido.
    const matching = and(eq(products.isActive, true), search ? inArray(products.id, await findProductIds(search)) : undefined);
    // `?estado=` whitelist; same rules as the page's stock badges.
    const states: Record<string, SQL> = {
      'sin-cargar': sql`(${products.isStockManaged} and ${inventory.id} is null)`,
      'sin-stock': sql`(${products.isStockManaged} and ${inventory.quantity} <= 0)`,
      bajo: sql`(${products.isStockManaged} and ${inventory.quantity} > 0 and ${inventory.quantity} < greatest(${products.minStock}, 10))`,
    };
    const where = and(matching, Object.hasOwn(states, state) ? states[state] : undefined);

    const qty = sql`coalesce(${inventory.quantity}, 0)`;
    const estimate = estimatedCostSql(sql`"Product"."id"`);
    const cost = sql<string>`coalesce(nullif(${inventory.avgCost}, 0), ${estimate}, 0)`;
    // `?order=` whitelist; anything else sorts by name. `status` mirrors the page's stock badges.
    const sorts: Record<string, AnyColumn | SQL> = {
      sku: products.sku,
      quantity: qty,
      avgCost: cost,
      value: sql`${qty} * ${cost}`,
      status: sql`case when not ${products.isStockManaged} then 5 when ${inventory.id} is null then 4 when ${qty} <= 0 then 0 when ${products.minStock} > 0 and ${qty} < ${products.minStock} then 1 when ${qty} < 10 then 2 else 3 end`,
    };
    const by = Object.hasOwn(sorts, order) ? sorts[order] : products.name;

    const rows = await db
      .select({ product: products, inventory, cost })
      .from(products)
      .leftJoin(inventory, eq(inventory.productId, products.id))
      .where(where)
      .orderBy(sql`${by} ${sql.raw(descending ? 'desc' : 'asc')} nulls last`, products.id)
      .limit(limit)
      .offset(offset);
    const [counts] = await db
      .select({
        total: sql<number>`count(*) filter (where ${where ?? sql`true`})::int`,
        all: sql<number>`count(*)::int`,
        uncounted: sql<number>`count(*) filter (where ${states['sin-cargar']})::int`,
        empty: sql<number>`count(*) filter (where ${states['sin-stock']})::int`,
        low: sql<number>`count(*) filter (where ${states.bajo})::int`,
      })
      .from(products)
      .leftJoin(inventory, eq(inventory.productId, products.id))
      .where(matching);

    const data = rows.map(({ inventory: inv, product, cost: unitCost }) => ({
      id: inv?.id ?? product.id,
      productId: product.id,
      quantity: inv?.quantity ?? 0,
      counted: Boolean(inv),
      avgCost: unitCost,
      costEstimated: Number(unitCost) > 0 && !(Number(inv?.avgCost ?? 0) > 0),
      version: inv?.version ?? 0,
      product,
    }));
    return { data, total: counts.total, counts, page, limit };
  },

  /**
   * Movement history, newest first by default (`type: 'PURCHASE'` = the purchases list).
   * `search` matches the product (name / SKU / barcode) or the reference.
   */
  async findMovements(
    filters: { type?: MovementType; from?: string; to?: string; search?: string; order?: string; desc?: boolean; page?: number; limit?: number } = {},
  ) {
    const { type, from, to, search = '', order = '', desc: descending = true, page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;
    const { stockMovements: m, products, users } = schema;

    const conditions = [];
    if (type) conditions.push(eq(m.type, type));
    if (from) conditions.push(gte(m.createdAt, argentineDayRangeUtc(from).from));
    if (to) conditions.push(lt(m.createdAt, argentineDayRangeUtc(to).to));
    const match = productSearchWhere(search);
    if (match) {
      conditions.push(
        or(inArray(m.productId, db.select({ id: products.id }).from(products).where(match)), ilike(m.reference, `%${search.trim()}%`))!,
      );
    }
    const where = conditions.length ? and(...conditions) : undefined;

    // `?order=` whitelist; anything else sorts by date.
    const sorts: Record<string, AnyColumn | SQL> = {
      name: products.name,
      type: m.type,
      quantity: m.quantity,
      unitCost: m.unitCost,
      subtotal: sql`${m.quantity} * coalesce(${m.unitCost}, 0)`,
      username: users.username,
      reference: m.reference,
    };
    const by = Object.hasOwn(sorts, order) ? sorts[order] : m.createdAt;

    const data = await db
      .select({
        id: m.id,
        createdAt: m.createdAt,
        type: m.type,
        quantity: m.quantity,
        unitCost: m.unitCost,
        reference: m.reference,
        receiptId: m.receiptId,
        productName: products.name,
        productSku: products.sku,
        productBarcode: products.barcode,
        username: users.username,
      })
      .from(m)
      .leftJoin(products, eq(products.id, m.productId))
      .leftJoin(users, eq(users.id, m.userId))
      .where(where)
      .orderBy(sql`${by} ${sql.raw(descending ? 'desc' : 'asc')} nulls last`, desc(m.id))
      .limit(limit)
      .offset(offset);
    const total = await db.$count(m, where);

    return { data, total, page, limit };
  },

  async getValuedInventory(filters: { page?: number; limit?: number; search?: string; order?: string; desc?: boolean } = {}) {
    const { page = 1, limit = 50, search = '', order = '', desc: descending = true } = filters;
    const offset = (page - 1) * limit;
    const { inventory, products } = schema;
    const match = productSearchWhere(search);
    // Rows, count and totals all follow the search, so the totals describe what is listed.
    const where = match
      ? inArray(inventory.productId, db.select({ id: products.id }).from(products).where(match))
      : undefined;

    const defaultTier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.isDefault, true),
    });

    // Sale price: the default tier price (or the first price when there is no default tier),
    // ordered by id; 0 when missing. Literal identifiers: the totals query is single-table.
    const tierFilter = defaultTier ? sql`and "ProductPrice"."priceTierId" = ${defaultTier.id}` : sql``;
    const salePrice = sql`coalesce((select "ProductPrice"."price" from ${schema.productPrices} where "ProductPrice"."productId" = "Inventory"."productId" ${tierFilter} order by "ProductPrice"."id" limit 1), 0)`;
    const estimate = estimatedCostSql(sql`"Inventory"."productId"`);
    const cost = sql<string>`coalesce(nullif("Inventory"."avgCost", 0), ${estimate}, 0)`;
    const stockValue = sql`${inventory.quantity} * ${cost}`;

    // `?order=` whitelist; anything else sorts by stock value (highest first by default).
    const sorts: Record<string, AnyColumn | SQL> = {
      name: products.name,
      stock: inventory.quantity,
      avgCost: cost,
      salePrice,
      saleValue: sql`${inventory.quantity} * ${salePrice}`,
    };
    const by = Object.hasOwn(sorts, order) ? sorts[order] : stockValue;

    const items = await db
      .select({
        productId: inventory.productId,
        productName: products.name,
        productSku: products.sku,
        quantity: inventory.quantity,
        avgCost: cost,
        costEstimated: sql<boolean>`("Inventory"."avgCost" = 0 and ${cost} > 0)`,
        salePrice: sql<string>`${salePrice}`,
      })
      .from(inventory)
      .innerJoin(products, eq(products.id, inventory.productId))
      .where(where)
      // productId breaks ties so pages are deterministic.
      .orderBy(sql`${by} ${sql.raw(descending ? 'desc' : 'asc')} nulls last`, inventory.productId)
      .limit(limit)
      .offset(offset);
    const [{ total, totalCostValue, totalSaleValue }] = await db
      .select({
        total: count(),
        totalCostValue: sql<string>`coalesce(sum(${stockValue}), 0)`,
        totalSaleValue: sql<string>`coalesce(sum(${inventory.quantity} * ${salePrice}), 0)`,
      })
      .from(inventory)
      .where(where);

    const data = items.map((inv) => {
      const sellPrice = Number(inv.salePrice);
      return {
        productId: inv.productId,
        productName: inv.productName,
        productSku: inv.productSku ?? '',
        stock: inv.quantity,
        avgCost: Number(inv.avgCost).toFixed(2),
        costEstimated: inv.costEstimated,
        stockValue: (Number(inv.avgCost) * inv.quantity).toFixed(2),
        salePrice: sellPrice.toFixed(2),
        saleValue: (sellPrice * inv.quantity).toFixed(2),
      };
    });

    return {
      data,
      total,
      page,
      limit,
      totalCostValue: Number(totalCostValue).toFixed(2),
      totalSaleValue: Number(totalSaleValue).toFixed(2),
    };
  },

  /**
   * Stock adjustment, in delta mode (`quantity`) or atomic target mode (`targetQuantity`, with an
   * optional `expectedStock` the user saw). The delta is computed under the row lock. If avgCost is
   * given and differs from the current one, it is corrected in the same transaction.
   * `allowNoChange` records a count that matched the system (or a first count of 0) instead of failing.
   * Manual adjustments may leave stock negative on purpose (unlike decrementStock).
   */
  async adjustStock(
    data: { productId: string; reference: string; avgCost?: number; submitKey?: unknown } & (
      | { quantity: number }
      | { targetQuantity: number; expectedStock?: number; allowNoChange?: boolean }
    ),
    userId?: string,
  ) {
    let costUpdated = false;
    const movement = await db.transaction(async (tx) => {
      await claimSubmitKey(tx, data.submitKey);
      const inv = await lockInventory(tx, data.productId, true);
      let delta: number;
      if ('targetQuantity' in data) {
        if (data.expectedStock !== undefined && inv.quantity !== data.expectedStock) throw StockConflictError(data.productId);
        delta = data.targetQuantity - inv.quantity;
        if (delta === 0 && !data.allowNoChange) throw new BusinessError('El stock no cambió. Modificá la cantidad y el motivo.', 400, 'NO_STOCK_CHANGE');
      } else {
        delta = data.quantity;
      }

      await tx
        .update(schema.inventory)
        .set({ quantity: inv.quantity + delta, version: inv.version + 1, updatedAt: new Date() })
        .where(eq(schema.inventory.productId, data.productId));

      const [created] = await tx
        .insert(schema.stockMovements)
        .values({
          productId: data.productId,
          type: 'ADJUSTMENT',
          quantity: delta,
          unitCost: delta > 0 ? null : inv.avgCost,
          reference: data.reference,
          userId,
        })
        .returning();

      if (data.avgCost !== undefined && data.avgCost !== Number(inv.avgCost)) {
        await applyAvgCost(tx, data.productId, { avgCost: data.avgCost, reason: data.reference }, userId);
        costUpdated = true;
      }

      return created;
    });
    if (costUpdated) clearCommercialInsightsCache();
    return movement;
  },

  /** What each product cost the last time it was bought, and from whom. */
  async getLastPurchases() {
    const { stockMovements: m } = schema;
    const rows = await db
      .selectDistinctOn([m.productId], { productId: m.productId, unitCost: m.unitCost, reference: m.reference, createdAt: m.createdAt })
      .from(m)
      .where(eq(m.type, 'PURCHASE'))
      .orderBy(m.productId, desc(m.createdAt));
    return rows.map(({ reference, ...row }) => ({ ...row, supplier: supplierName(reference) }));
  },

  /** Suppliers typed before, most used first. */
  async getSuppliers(): Promise<string[]> {
    const { stockMovements: m } = schema;
    const rows = await db
      .select({ name: sql<string>`trim(${m.reference})` })
      .from(m)
      .where(and(eq(m.type, 'PURCHASE'), sql`trim(${m.reference}) <> ''`))
      .groupBy(sql`trim(${m.reference})`)
      .orderBy(desc(count()))
      .limit(100);
    return rows.map((r) => supplierName(r.name)).filter(Boolean);
  },

  /**
   * Purchases with their rows, newest first. The rows of one purchase share the transaction
   * timestamp. `search` matches any product (name / SKU / barcode) or the reference.
   */
  async findPurchases(filters: { from: string; to: string; search?: string; page?: number; limit?: number }) {
    const { from, to, search = '', page = 1, limit = 50 } = filters;
    const { stockMovements: m, products, users } = schema;
    const match = productSearchWhere(search);
    const found = match
      ? sql`bool_or(${or(inArray(m.productId, db.select({ id: products.id }).from(products).where(match)), ilike(m.reference, `%${search.trim()}%`))})`
      : undefined;
    const purchases = db
      .select({
        id: sql<string>`min(${m.id}::text)`.as('id'),
        createdAt: m.createdAt,
        reference: m.reference,
        receiptId: m.receiptId,
        username: sql<string | null>`min(${users.username})`.as('username'),
        total: sql<string>`sum(${m.quantity} * coalesce(${m.unitCost}, 0))`.as('total'),
        items: sql<{ productId: string; name: string; quantity: number; unitCost: number }[]>`json_agg(json_build_object(
          'productId', ${m.productId}, 'name', ${products.name}, 'quantity', ${m.quantity}, 'unitCost', coalesce(${m.unitCost}, 0)
        ) order by ${products.name})`.as('items'),
      })
      .from(m)
      .innerJoin(products, eq(products.id, m.productId))
      .leftJoin(users, eq(users.id, m.userId))
      .where(and(eq(m.type, 'PURCHASE'), gte(m.createdAt, argentineDayRangeUtc(from).from), lt(m.createdAt, argentineDayRangeUtc(to).to)))
      .groupBy(m.createdAt, m.userId, m.reference, m.receiptId)
      .having(found)
      .as('purchases');

    const [data, [totals]] = await Promise.all([
      db.select().from(purchases).orderBy(desc(purchases.createdAt), purchases.id).limit(limit).offset((page - 1) * limit),
      db.select({ total: count(), amount: sql`coalesce(sum(${purchases.total}), 0)`.mapWith(Number) }).from(purchases),
    ]);
    return { data: data.map((p) => ({ ...p, total: Number(p.total) })), ...totals };
  },

  /** A purchase of the last days with exactly the same products and units, if any. */
  async findRepeatedPurchase(items: Array<{ productId: string; quantity: number }>, now = new Date()) {
    const { stockMovements: m } = schema;
    const rows = await db
      .select({ productId: m.productId, quantity: m.quantity, createdAt: m.createdAt, reference: m.reference })
      .from(m)
      .where(and(eq(m.type, 'PURCHASE'), gte(m.createdAt, new Date(now.getTime() - 3 * 24 * 60 * 60 * 1000))))
      .orderBy(desc(m.createdAt));
    const byPurchase = new Map<number, typeof rows>();
    for (const row of rows) {
      const key = row.createdAt.getTime();
      byPurchase.set(key, [...(byPurchase.get(key) ?? []), row]);
    }
    return [...byPurchase.values()].find((p) => isSamePurchase(p, items))?.[0];
  },

  async purchaseStock(
    data: {
      items: Array<{ productId: string; quantity: number; unitCost: number }>;
      reference?: string;
      receiptImageBase64?: string;
      submitKey?: unknown;
    },
    userId?: string,
  ) {
    return db.transaction(async (tx) => {
      await claimSubmitKey(tx, data.submitKey);
      let receiptId: string | undefined = undefined;
      if (data.receiptImageBase64) {
        const [insertedReceipt] = await tx
          .insert(schema.purchaseReceipts)
          .values({
            reference: data.reference,
            imageBase64: data.receiptImageBase64,
          })
          .returning({ id: schema.purchaseReceipts.id });
        receiptId = insertedReceipt?.id;
      }

      await inventoryService.incrementStock(tx, data.items, 'PURCHASE', data.reference, userId, receiptId);

      const productIds = data.items.map((i) => i.productId);
      return tx.query.stockMovements.findMany({
        where: and(inArray(schema.stockMovements.productId, productIds), eq(schema.stockMovements.type, 'PURCHASE')),
        orderBy: desc(schema.stockMovements.createdAt),
        limit: data.items.length,
      });
    });
  },
};
