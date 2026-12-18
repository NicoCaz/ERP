import { and, asc, count, desc, eq, gte, ilike, inArray, lt, lte, or, sql } from 'drizzle-orm';
import { db, schema, type DB, type Tx } from './db';
import { BusinessError } from './catalog';
import { round2 } from '$lib/utils';
import { RESTOCK_WINDOW_DAYS, restockEstimate } from '$lib/restock.js';
import { aggregateStockItems, computeAvailableDeduction } from '$lib/stock-deduction';
import { isUuid } from '$lib/checkout-guards';
import { argentineDayRangeUtc } from '$lib/pos-invoicing';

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

/** Sets avgCost and logs a COST_CORRECTION movement. Run inside db.transaction. */
async function applyAvgCost(tx: Tx, productId: string, data: { avgCost: number; reason: string }, userId?: string) {
  const inv = await get(tx, productId);
  if (!inv) throw ProductNotInInventoryError(productId);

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
   * Optimistic locking per row; items are aggregated and sorted to avoid deadlocks. Run inside db.transaction.
   */
  async decrementStock(
    tx: Tx,
    items: Array<{ productId: string; quantity: number }>,
    reference?: string,
    userId?: string,
  ): Promise<void> {
    for (const item of aggregateStockItems(items)) {
      const inv = await get(tx, item.productId);
      const deducted = computeAvailableDeduction(inv?.quantity, item.quantity);
      if (!inv || deducted <= 0) continue;

      const updated = await tx
        .update(schema.inventory)
        .set({ quantity: inv.quantity - deducted, version: inv.version + 1, updatedAt: new Date() })
        .where(and(eq(schema.inventory.productId, item.productId), eq(schema.inventory.version, inv.version)))
        .returning();
      if (updated.length === 0) throw StockConflictError(item.productId);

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

  /** Incrementa stock (compra, devolución, producción), recalculando costo promedio ponderado. */
  async incrementStock(
    tx: Tx,
    items: Array<{ productId: string; quantity: number; unitCost?: number }>,
    type: MovementType,
    reference?: string,
    userId?: string,
    receiptId?: string,
  ): Promise<void> {
    for (const item of items) {
      const inv = await get(tx, item.productId);

      let avgCost = inv ? Number(inv.avgCost) : 0;
      if (item.unitCost !== undefined) {
        const cost = item.unitCost;
        const currentQty = inv?.quantity ?? 0;
        if (currentQty <= 0) {
          avgCost = cost;
        } else {
          // WAC = (stockActual * avgCostActual + cantidadComprada * unitCost) / (stockActual + cantidadComprada)
          avgCost = round2((avgCost * currentQty + cost * item.quantity) / (currentQty + item.quantity));
        }
      }

      if (!inv) {
        await tx.insert(schema.inventory).values({
          productId: item.productId,
          quantity: item.quantity,
          avgCost: String(avgCost),
          version: 0,
        });
      } else {
        const updated = await tx
          .update(schema.inventory)
          .set({ quantity: inv.quantity + item.quantity, avgCost: String(avgCost), version: inv.version + 1, updatedAt: new Date() })
          .where(and(eq(schema.inventory.productId, item.productId), eq(schema.inventory.version, inv.version)))
          .returning();
        if (updated.length === 0) throw StockConflictError(item.productId);
      }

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

  async getAvgCost(tx: Tx, productId: string): Promise<number> {
    return Number((await get(tx, productId))?.avgCost ?? 0);
  },

  async setAvgCost(productId: string, data: { avgCost: number; reason: string }, userId?: string) {
    return db.transaction((tx) => applyAvgCost(tx, productId, data, userId));
  },

  async findPurchases(filters: { page?: number; limit?: number; from?: string; to?: string } = {}) {
    const { page = 1, limit = 50, from, to } = filters;
    const offset = (page - 1) * limit;

    const conditions = [eq(schema.stockMovements.type, 'PURCHASE')];
    if (from) conditions.push(gte(schema.stockMovements.createdAt, argentineDayRangeUtc(from).from));
    if (to) conditions.push(lt(schema.stockMovements.createdAt, argentineDayRangeUtc(to).to));
    const where = and(...conditions);

    const data = await db.query.stockMovements.findMany({
      where,
      orderBy: desc(schema.stockMovements.createdAt),
      limit,
      offset,
      with: {
        product: { columns: { name: true, sku: true, barcode: true } },
        user: { columns: { username: true } },
        receipt: { columns: { id: true } },
      },
    });
    const total = await db.$count(schema.stockMovements, where);

    return { data, total, page, limit };
  },

  /** Receipt photo for the on-demand viewer; undefined for an unknown or malformed id. */
  async getReceipt(id: string) {
    if (!isUuid(id)) return undefined;
    return db.query.purchaseReceipts.findFirst({
      where: eq(schema.purchaseReceipts.id, id),
      columns: { id: true, reference: true, imageBase64: true },
    });
  },

  /** Stock and avgCost per product, for pickers that project WAC without loading the catalog. */
  async getStockLevels() {
    return db
      .select({ productId: schema.inventory.productId, quantity: schema.inventory.quantity, avgCost: schema.inventory.avgCost })
      .from(schema.inventory);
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

    const rows = await db
      .select({
        id: products.id,
        name: products.name,
        sku: products.sku,
        unitLabel: products.unitLabel,
        stock: sql<number>`coalesce(${inventory.quantity}, 0)`,
        sold: sql`coalesce(${recentSales.units}, 0)`.mapWith(Number),
      })
      .from(products)
      .leftJoin(inventory, eq(inventory.productId, products.id))
      .leftJoin(recentSales, eq(recentSales.productId, products.id))
      .where(and(eq(products.isActive, true), eq(products.isStockManaged, true)))
      .orderBy(asc(products.name), asc(products.id));

    return rows
      .map((row) => ({ ...row, ...restockEstimate(row.sold, row.stock) }))
      .sort((a, b) => b.suggested - a.suggested);
  },

  async findAll(filters: { search?: string; page?: number; limit?: number; desc?: boolean } = {}) {
    const { search, page = 1, limit = 50, desc: descending = false } = filters;
    const offset = (page - 1) * limit;

    // Se lista desde Product, no desde Inventory: la fila de inventario recien nace cuando
    // entra stock, asi que un catalogo sin movimientos no mostraria ni un producto. Los que
    // todavia no tienen movimientos aparecen en cero, que es su stock real.
    const conditions = [eq(schema.products.isActive, true)];
    if (search) {
      conditions.push(
        or(ilike(schema.products.name, `%${search}%`), ilike(schema.products.sku, `%${search}%`))!,
      );
    }
    const where = and(...conditions);

    const rows = await db.query.products.findMany({
      where,
      with: { inventory: true },
      orderBy: (p, o) => (descending ? o.desc(p.name) : o.asc(p.name)),
      limit,
      offset,
    });
    const total = await db.$count(schema.products, where);

    const data = rows.map(({ inventory: inv, ...product }) => ({
      id: inv?.id ?? product.id,
      productId: product.id,
      quantity: inv?.quantity ?? 0,
      avgCost: inv?.avgCost ?? '0',
      version: inv?.version ?? 0,
      product,
    }));
    return { data, total, page, limit };
  },

  async findMovements(filters: { from?: string; to?: string; page?: number; limit?: number } = {}) {
    const { from, to, page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (from) conditions.push(gte(schema.stockMovements.createdAt, argentineDayRangeUtc(from).from));
    if (to) conditions.push(lt(schema.stockMovements.createdAt, argentineDayRangeUtc(to).to));
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.stockMovements.findMany({
      where,
      orderBy: desc(schema.stockMovements.createdAt),
      limit,
      offset,
      with: {
        product: { columns: { name: true, sku: true } },
        user: { columns: { id: true, username: true } },
      },
    });
    const total = await db.$count(schema.stockMovements, where);

    return { data, total, page, limit };
  },

  async getValuedInventory(filters: { page?: number; limit?: number } = {}) {
    const { page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const defaultTier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.isDefault, true),
    });

    const items = await db.query.inventory.findMany({
      // Deterministic pages: highest stock value first, productId breaks ties.
      orderBy: (inv, o) => [o.desc(sql`${inv.quantity} * ${inv.avgCost}`), o.asc(inv.productId)],
      limit,
      offset,
      with: {
        product: {
          columns: { name: true, sku: true },
          with: {
            prices: defaultTier
              ? { where: eq(schema.productPrices.priceTierId, defaultTier.id), orderBy: asc(schema.productPrices.id), limit: 1 }
              : { orderBy: asc(schema.productPrices.id), limit: 1 },
          },
        },
      },
    });
    // Same price rule as each row: the default tier price (or the first price when there is
    // no default tier), ordered by id so both pick the same row; 0 when missing.
    const tierFilter = defaultTier ? sql`and ${schema.productPrices.priceTierId} = ${defaultTier.id}` : sql``;
    const [{ total, totalCostValue, totalSaleValue }] = await db
      .select({
        total: count(),
        totalCostValue: sql<string>`coalesce(sum(${schema.inventory.quantity} * ${schema.inventory.avgCost}), 0)`,
        totalSaleValue: sql<string>`coalesce(sum(${schema.inventory.quantity} * coalesce((select ${schema.productPrices.price} from ${schema.productPrices} where ${schema.productPrices.productId} = ${schema.inventory.productId} ${tierFilter} order by ${schema.productPrices.id} limit 1), 0)), 0)`,
      })
      .from(schema.inventory);

    const data = items.map((inv) => {
      const sellPrice = inv.product.prices[0]?.price ? Number(inv.product.prices[0].price) : 0;
      return {
        productId: inv.productId,
        productName: inv.product.name,
        productSku: inv.product.sku ?? '',
        stock: inv.quantity,
        avgCost: Number(inv.avgCost).toFixed(2),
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

  /** Stock adjustment; if avgCost is given and differs from the current one, it is corrected in the same transaction. */
  async adjustStock(
    data: { productId: string; quantity: number; reference: string; avgCost?: number },
    userId?: string,
  ) {
    return db.transaction(async (tx) => {
      const isPositive = data.quantity > 0;
      if (isPositive) {
        await inventoryService.incrementStock(tx, [{ productId: data.productId, quantity: data.quantity }], 'ADJUSTMENT', data.reference, userId);
      } else {
        // Manual adjustments may leave stock negative on purpose (unlike decrementStock).
        const inv = await get(tx, data.productId);
        if (!inv) {
          await tx.insert(schema.inventory).values({
            productId: data.productId,
            quantity: data.quantity,
            avgCost: '0',
            version: 0,
          });
        } else {
          const updated = await tx
            .update(schema.inventory)
            .set({ quantity: inv.quantity + data.quantity, version: inv.version + 1, updatedAt: new Date() })
            .where(and(eq(schema.inventory.productId, data.productId), eq(schema.inventory.version, inv.version)))
            .returning();
          if (updated.length === 0) throw StockConflictError(data.productId);
        }

        await tx.insert(schema.stockMovements).values({
          productId: data.productId,
          type: 'ADJUSTMENT',
          quantity: data.quantity,
          unitCost: inv?.avgCost ?? '0',
          reference: data.reference,
          userId,
        });
      }

      if (data.avgCost !== undefined && data.avgCost !== (await inventoryService.getAvgCost(tx, data.productId))) {
        await applyAvgCost(tx, data.productId, { avgCost: data.avgCost, reason: data.reference }, userId);
      }

      const recent = await tx.query.stockMovements.findFirst({
        where: and(eq(schema.stockMovements.productId, data.productId), eq(schema.stockMovements.type, 'ADJUSTMENT')),
        orderBy: desc(schema.stockMovements.createdAt),
      });
      return recent!;
    });
  },

  async purchaseStock(
    data: {
      items: Array<{ productId: string; quantity: number; unitCost: number }>;
      reference?: string;
      receiptImageBase64?: string;
    },
    userId?: string,
  ) {
    return db.transaction(async (tx) => {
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
