import { and, desc, eq, gte, ilike, inArray, lte, or, sql } from 'drizzle-orm';
import { db, schema, type DB } from './db';
import { BusinessError } from './catalog';

type Tx = Parameters<Parameters<DB['transaction']>[0]>[0];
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

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

export const inventoryService = {
  /** Descuenta stock atómicamente con optimistic locking. Crea un StockMovement SALE por producto. Run inside db.transaction. */
  async decrementStock(
    tx: Tx,
    items: Array<{ productId: string; quantity: number }>,
    reference?: string,
    userId?: string,
  ): Promise<void> {
    for (const item of items) {
      const inv = await tx.query.inventory.findFirst({
        where: eq(schema.inventory.productId, item.productId),
      });
      if (!inv) throw ProductNotInInventoryError(item.productId);
      // ponytail: stock puede quedar negativo a propósito — el stock inicial nunca
      // se cargó. Para volver a frenar la venta: if (inv.quantity < item.quantity) throw.

      const updated = await tx
        .update(schema.inventory)
        .set({ quantity: inv.quantity - item.quantity, version: inv.version + 1, updatedAt: new Date() })
        .where(and(eq(schema.inventory.productId, item.productId), eq(schema.inventory.version, inv.version)))
        .returning();
      if (updated.length === 0) throw StockConflictError(item.productId);

      await tx.insert(schema.stockMovements).values({
        productId: item.productId,
        type: 'SALE',
        quantity: -item.quantity,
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
      const inv = await tx.query.inventory.findFirst({
        where: eq(schema.inventory.productId, item.productId),
      });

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
    const inv = await tx.query.inventory.findFirst({ where: eq(schema.inventory.productId, productId) });
    return inv ? Number(inv.avgCost) : 0;
  },

  async setAvgCost(productId: string, data: { avgCost: number; reason: string }, userId?: string) {
    return db.transaction(async (tx) => {
      const inv = await tx.query.inventory.findFirst({ where: eq(schema.inventory.productId, productId) });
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
    });
  },

  async findPurchases(filters: { page?: number; limit?: number; productId?: string; from?: string; to?: string } = {}) {
    const { page = 1, limit = 50, productId, from, to } = filters;
    const offset = (page - 1) * limit;

    const conditions = [eq(schema.stockMovements.type, 'PURCHASE')];
    if (productId) conditions.push(eq(schema.stockMovements.productId, productId));
    if (from) conditions.push(gte(schema.stockMovements.createdAt, new Date(from)));
    if (to) conditions.push(lte(schema.stockMovements.createdAt, endOfDay(to)));
    const where = and(...conditions);

    const data = await db.query.stockMovements.findMany({
      where,
      orderBy: desc(schema.stockMovements.createdAt),
      limit,
      offset,
      with: {
        product: { columns: { name: true, sku: true, barcode: true } },
        user: { columns: { username: true } },
        receipt: { columns: { id: true, imageBase64: true } },
      },
    });
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.stockMovements)
      .where(where);

    return { data, total, page, limit };
  },

  async correctPurchaseCost(movementId: string, data: { unitCost: number; reason: string }, userId?: string) {
    return db.transaction(async (tx) => {
      const movement = await tx.query.stockMovements.findFirst({
        where: eq(schema.stockMovements.id, movementId),
      });
      if (!movement) throw new BusinessError('Movimiento no encontrado', 404, 'MOVEMENT_NOT_FOUND');
      if (movement.type !== 'PURCHASE') throw new BusinessError(
        `El movimiento ${movementId} no es una compra (PURCHASE), no se puede corregir su costo.`,
        400,
        'NOT_A_PURCHASE',
      );

      const inv = await tx.query.inventory.findFirst({
        where: eq(schema.inventory.productId, movement.productId),
      });
      if (!inv) throw ProductNotInInventoryError(movement.productId);

      const oldCost = movement.unitCost ? Number(movement.unitCost) : 0;
      const newCost = data.unitCost;
      const diff = newCost - oldCost;

      const currentQty = inv.quantity;
      let newAvgCost = Number(inv.avgCost);
      if (currentQty <= 0) {
        newAvgCost = newCost;
      } else {
        // avgCost += (nuevoCost - viejoCost) × min(qtyCompra, stockActual) / stockActual
        const qtyToApply = Math.min(movement.quantity, currentQty);
        newAvgCost = round2(newAvgCost + (diff * qtyToApply) / currentQty);
      }

      const updatedInv = await tx
        .update(schema.inventory)
        .set({ avgCost: String(newAvgCost), version: inv.version + 1, updatedAt: new Date() })
        .where(and(eq(schema.inventory.productId, movement.productId), eq(schema.inventory.version, inv.version)))
        .returning();
      if (updatedInv.length === 0) throw StockConflictError(movement.productId);

      const [updatedMovement] = await tx
        .update(schema.stockMovements)
        .set({ unitCost: String(newCost), updatedAt: new Date() })
        .where(eq(schema.stockMovements.id, movementId))
        .returning();

      await tx.insert(schema.stockMovements).values({
        productId: movement.productId,
        type: 'COST_CORRECTION',
        quantity: 0,
        unitCost: String(newCost),
        reference: `Corrección compra ${movementId}: ${data.reason}`,
        userId,
      });

      return updatedMovement;
    });
  },

  async getStock(productId: string): Promise<number> {
    const inv = await db.query.inventory.findFirst({ where: eq(schema.inventory.productId, productId) });
    return inv?.quantity ?? 0;
  },

  async getByProductId(productId: string) {
    return db.query.inventory.findFirst({ where: eq(schema.inventory.productId, productId) });
  },

  async findAll(filters: { search?: string; categoryId?: string; lowStock?: boolean; page?: number; limit?: number } = {}) {
    const { search, categoryId, lowStock, page = 1, limit = 50 } = filters;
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
    if (categoryId) conditions.push(eq(schema.products.categoryId, categoryId));
    const where = and(...conditions);

    const toRow = (p: typeof schema.products.$inferSelect & { inventory: typeof schema.inventory.$inferSelect | null }) => {
      const { inventory: inv, ...product } = p;
      return {
        id: inv?.id ?? p.id,
        productId: p.id,
        quantity: inv?.quantity ?? 0,
        avgCost: inv?.avgCost ?? '0',
        version: inv?.version ?? 0,
        product,
      };
    };

    if (lowStock) {
      const all = await db.query.products.findMany({ where, with: { inventory: true } });
      const filtered = all
        .map(toRow)
        .filter((row) => row.product.minStock > 0 && row.quantity < row.product.minStock);
      return { data: filtered.slice(offset, offset + limit), total: filtered.length, page, limit };
    }

    const rows = await db.query.products.findMany({
      where,
      with: { inventory: true },
      orderBy: (p, { asc }) => asc(p.name),
      limit,
      offset,
    });
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.products)
      .where(where);

    return { data: rows.map(toRow), total, page, limit };
  },

  async findMovements(filters: { productId?: string; type?: string; from?: string; to?: string; page?: number; limit?: number } = {}) {
    const { productId, type, from, to, page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (productId) conditions.push(eq(schema.stockMovements.productId, productId));
    if (type) conditions.push(eq(schema.stockMovements.type, type as MovementType));
    if (from) conditions.push(gte(schema.stockMovements.createdAt, new Date(from)));
    if (to) conditions.push(lte(schema.stockMovements.createdAt, endOfDay(to)));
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
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.stockMovements)
      .where(where);

    return { data, total, page, limit };
  },

  async getValuedInventory(filters: { page?: number; limit?: number } = {}) {
    const { page = 1, limit = 50 } = filters;
    const offset = (page - 1) * limit;

    const defaultTier = await db.query.priceTiers.findFirst({
      where: eq(schema.priceTiers.isDefault, true),
    });

    const items = await db.query.inventory.findMany({
      limit,
      offset,
      with: {
        product: {
          columns: { name: true, sku: true },
          with: {
            prices: defaultTier
              ? { where: eq(schema.productPrices.priceTierId, defaultTier.id), limit: 1 }
              : { limit: 1 },
          },
        },
      },
    });
    const [{ value: total }] = await db.select({ value: sql<number>`count(*)::int` }).from(schema.inventory);

    const allInventory = await db
      .select({ quantity: schema.inventory.quantity, avgCost: schema.inventory.avgCost })
      .from(schema.inventory);
    const totalCostValue = allInventory.reduce((sum, inv) => sum + Number(inv.avgCost) * inv.quantity, 0);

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

    return { data, total, page, limit, totalCostValue: totalCostValue.toFixed(2) };
  },

  async adjustStock(data: { productId: string; quantity: number; reference: string }, userId?: string) {
    return db.transaction(async (tx) => {
      const isPositive = data.quantity > 0;
      if (isPositive) {
        await inventoryService.incrementStock(tx, [{ productId: data.productId, quantity: data.quantity }], 'ADJUSTMENT', data.reference, userId);
      } else {
        // Los ajustes manuales SÍ pueden dejar stock negativo a propósito (a diferencia de decrementStock).
        const inv = await tx.query.inventory.findFirst({ where: eq(schema.inventory.productId, data.productId) });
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

  async productionStock(data: { items: Array<{ productId: string; quantity: number; unitCost?: number }>; reference?: string }, userId?: string) {
    return db.transaction(async (tx) => {
      await inventoryService.incrementStock(tx, data.items, 'PRODUCTION', data.reference, userId);

      const productIds = data.items.map((i) => i.productId);
      return tx.query.stockMovements.findMany({
        where: and(inArray(schema.stockMovements.productId, productIds), eq(schema.stockMovements.type, 'PRODUCTION')),
        orderBy: desc(schema.stockMovements.createdAt),
        limit: data.items.length,
      });
    });
  },
};
