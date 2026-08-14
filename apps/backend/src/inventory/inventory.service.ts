import { Injectable } from '@nestjs/common';
import { Prisma, MovementType, StockMovement, Inventory } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { AdjustStockDto } from './dto/adjust-stock.dto';
import { PurchaseStockDto } from './dto/purchase-stock.dto';
import { ProductionStockDto } from './dto/production-stock.dto';
import { SetAvgCostDto } from './dto/set-avg-cost.dto';
import { CorrectPurchaseCostDto } from './dto/correct-purchase-cost.dto';
import {
  InsufficientStockException,
  StockConflictException,
  ProductNotInInventoryException,
  NotAPurchaseException,
} from './exceptions/inventory.exceptions';

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

@Injectable()
export class InventoryService {
  constructor(private readonly db: DatabaseService) {}

  /**
   * Descuenta stock atómicamente con optimistic locking.
   * Crea un StockMovement tipo SALE por cada producto.
   */
  async decrementStock(
    tx: Prisma.TransactionClient,
    items: Array<{ productId: string; quantity: number }>,
    reference?: string,
    userId?: string,
  ): Promise<void> {
    for (const item of items) {
      const inv = await tx.inventory.findUnique({
        where: { productId: item.productId },
      });

      if (!inv) {
        throw new ProductNotInInventoryException(item.productId);
      }

      if (inv.quantity < item.quantity) {
        throw new InsufficientStockException(item.productId, inv.quantity, item.quantity);
      }

      const updated = await tx.inventory.updateMany({
        where: {
          productId: item.productId,
          version: inv.version,
        },
        data: {
          quantity: { decrement: item.quantity },
          version: { increment: 1 },
        },
      });

      if (updated.count === 0) {
        throw new StockConflictException(item.productId);
      }

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          type: MovementType.SALE,
          quantity: -item.quantity,
          unitCost: inv.avgCost,
          reference,
          userId,
        },
      });
    }
  }

  /**
   * Incrementa stock (compra, devolución, producción).
   */
  async incrementStock(
    tx: Prisma.TransactionClient,
    items: Array<{ productId: string; quantity: number; unitCost?: number }>,
    type: MovementType,
    reference?: string,
    userId?: string,
  ): Promise<void> {
    for (const item of items) {
      const inv = await tx.inventory.findUnique({
        where: { productId: item.productId },
      });

      let avgCost = inv?.avgCost ?? new Prisma.Decimal(0);
      
      if (item.unitCost !== undefined) {
        const cost = new Prisma.Decimal(item.unitCost);
        const currentQty = inv?.quantity ?? 0;
        
        if (currentQty <= 0) {
          avgCost = cost;
        } else {
          // WAC = (stockActual * avgCostActual + cantidadComprada * unitCost) / (stockActual + cantidadComprada)
          avgCost = avgCost.mul(currentQty).add(cost.mul(item.quantity)).div(currentQty + item.quantity).toDecimalPlaces(2);
        }
      }

      if (!inv) {
        await tx.inventory.create({
          data: {
            productId: item.productId,
            quantity: item.quantity,
            avgCost,
            version: 0,
          },
        });
      } else {
        const updated = await tx.inventory.updateMany({
          where: {
            productId: item.productId,
            version: inv.version,
          },
          data: {
            quantity: { increment: item.quantity },
            avgCost,
            version: { increment: 1 },
          },
        });
        
        if (updated.count === 0) {
          throw new StockConflictException(item.productId);
        }
      }

      await tx.stockMovement.create({
        data: {
          productId: item.productId,
          type,
          quantity: item.quantity,
          unitCost: item.unitCost ?? null,
          reference,
          userId,
        },
      });
    }
  }

  async getAvgCost(tx: Prisma.TransactionClient, productId: string): Promise<Prisma.Decimal> {
    const inv = await tx.inventory.findUnique({
      where: { productId },
    });
    return inv?.avgCost ?? new Prisma.Decimal(0);
  }

  async setAvgCost(productId: string, dto: SetAvgCostDto, userId?: string): Promise<Inventory> {
    return this.db.$transaction(async (tx) => {
      const inv = await tx.inventory.findUnique({ where: { productId } });
      if (!inv) throw new ProductNotInInventoryException(productId);

      const newAvgCost = new Prisma.Decimal(dto.avgCost);

      const updated = await tx.inventory.updateMany({
        where: { productId, version: inv.version },
        data: { avgCost: newAvgCost, version: { increment: 1 } },
      });

      if (updated.count === 0) throw new StockConflictException(productId);

      await tx.stockMovement.create({
        data: {
          productId,
          type: MovementType.COST_CORRECTION,
          quantity: 0,
          unitCost: newAvgCost,
          reference: dto.reason,
          userId,
        },
      });

      return tx.inventory.findUniqueOrThrow({ where: { productId } });
    });
  }

  async findPurchases(filters: { page?: number; limit?: number; productId?: string; from?: string; to?: string }) {
    const { page = 1, limit = 50, productId, from, to } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.StockMovementWhereInput = { type: MovementType.PURCHASE };
    if (productId) where.productId = productId;
    
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = endOfDay(to);
    }

    const [data, total] = await Promise.all([
      this.db.stockMovement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { name: true, sku: true, barcode: true } },
          user: { select: { username: true } },
        },
      }),
      this.db.stockMovement.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async correctPurchaseCost(movementId: string, dto: CorrectPurchaseCostDto, userId?: string): Promise<StockMovement> {
    return this.db.$transaction(async (tx) => {
      const movement = await tx.stockMovement.findUnique({ where: { id: movementId } });
      if (!movement) throw new Error('Movimiento no encontrado');
      if (movement.type !== MovementType.PURCHASE) throw new NotAPurchaseException(movementId);

      const inv = await tx.inventory.findUnique({ where: { productId: movement.productId } });
      if (!inv) throw new ProductNotInInventoryException(movement.productId);

      const oldCost = movement.unitCost ?? new Prisma.Decimal(0);
      const newCost = new Prisma.Decimal(dto.unitCost);
      const diff = newCost.sub(oldCost);

      const currentQty = inv.quantity;
      let newAvgCost = inv.avgCost;

      if (currentQty <= 0) {
        newAvgCost = newCost;
      } else {
        // avgCost += (nuevoCost - viejoCost) × min(qtyCompra, stockActual) / stockActual
        const qtyToApply = Math.min(movement.quantity, currentQty);
        newAvgCost = newAvgCost.add(diff.mul(qtyToApply).div(currentQty)).toDecimalPlaces(2);
      }

      const updatedInv = await tx.inventory.updateMany({
        where: { productId: movement.productId, version: inv.version },
        data: { avgCost: newAvgCost, version: { increment: 1 } },
      });

      if (updatedInv.count === 0) throw new StockConflictException(movement.productId);

      const updatedMovement = await tx.stockMovement.update({
        where: { id: movementId },
        data: { unitCost: newCost },
      });

      await tx.stockMovement.create({
        data: {
          productId: movement.productId,
          type: MovementType.COST_CORRECTION,
          quantity: 0,
          unitCost: newCost,
          reference: `Corrección compra ${movementId}: ${dto.reason}`,
          userId,
        },
      });

      return updatedMovement;
    });
  }

  async getStock(productId: string): Promise<number> {
    const inv = await this.db.inventory.findUnique({ where: { productId } });
    return inv?.quantity ?? 0;
  }

  async findAll(filters: { search?: string; categoryId?: string; lowStock?: boolean; page?: number; limit?: number }) {
    const { search, categoryId, lowStock, page = 1, limit = 50 } = filters;
    const skip = (page - 1) * limit;

    const productWhere: Prisma.ProductWhereInput = {};
    if (search) {
      productWhere.OR = [
        { name: { contains: search, mode: 'insensitive' } },
        { sku: { contains: search, mode: 'insensitive' } },
      ];
    }
    if (categoryId) productWhere.categoryId = categoryId;

    const where: Prisma.InventoryWhereInput = {};
    if (Object.keys(productWhere).length > 0) {
      where.product = productWhere;
    }

    if (lowStock) {
      const allInv = await this.db.inventory.findMany({
        where,
        include: { product: true },
      });
      const filtered = allInv.filter(
        (inv) => inv.product.minStock > 0 && inv.quantity < inv.product.minStock,
      );
      const paginated = filtered.slice(skip, skip + limit);
      return { data: paginated, total: filtered.length, page, limit };
    }

    const [data, total] = await Promise.all([
      this.db.inventory.findMany({
        where,
        skip,
        take: limit,
        include: { product: true },
      }),
      this.db.inventory.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async findMovements(filters: { productId?: string; type?: string; from?: string; to?: string; page?: number; limit?: number }) {
    const { productId, type, from, to, page = 1, limit = 50 } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.StockMovementWhereInput = {};
    if (productId) where.productId = productId;
    if (type) where.type = type as MovementType;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = endOfDay(to);
    }

    const [data, total] = await Promise.all([
      this.db.stockMovement.findMany({
        where,
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
        include: {
          product: { select: { name: true, sku: true } },
          user: { select: { id: true, username: true } },
        },
      }),
      this.db.stockMovement.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async getMovementsSummary(filters: { productId: string; from?: string; to?: string }) {
    const { productId, from, to } = filters;

    const inv = await this.db.inventory.findUnique({ where: { productId } });
    const currentStock = inv?.quantity ?? 0;

    const dateFilter: Prisma.StockMovementWhereInput = { productId };
    if (from || to) {
      dateFilter.createdAt = {};
      if (from) dateFilter.createdAt.gte = new Date(from);
      if (to) dateFilter.createdAt.lte = endOfDay(to);
    }

    const movements = await this.db.stockMovement.findMany({
      where: dateFilter,
      orderBy: { createdAt: 'asc' },
      include: {
        product: { select: { name: true } },
        user: { select: { id: true, username: true } },
      },
    });

    let entradas = 0;
    let salidas = 0;
    for (const m of movements) {
      if (m.quantity > 0) entradas += m.quantity;
      else salidas += Math.abs(m.quantity);
    }

    const netMovement = entradas - salidas;
    const stockInicial = currentStock - netMovement;
    const stockFinal = currentStock;

    return { stockInicial, entradas, salidas, stockFinal, movements };
  }

  async getValuedInventory(filters: { page?: number; limit?: number }) {
    const { page = 1, limit = 50 } = filters;
    const skip = (page - 1) * limit;

    const [items, total] = await Promise.all([
      this.db.inventory.findMany({
        skip,
        take: limit,
        include: {
          product: {
            select: {
              name: true,
              sku: true,
              prices: {
                where: { priceTier: { isDefault: true } },
                select: { price: true },
                take: 1,
              },
            },
          },
        },
      }),
      this.db.inventory.count(),
    ]);

    const allInventory = await this.db.inventory.findMany({
      select: { quantity: true, avgCost: true },
    });
    const totalCostValue = allInventory.reduce(
      (sum, inv) => sum.add(inv.avgCost.mul(inv.quantity)),
      new Prisma.Decimal(0),
    );

    const data = items.map((inv) => {
      const sellPrice = inv.product.prices[0]?.price ?? new Prisma.Decimal(0);
      return {
        productId: inv.productId,
        productName: inv.product.name,
        productSku: inv.product.sku,
        stock: inv.quantity,
        avgCost: inv.avgCost.toFixed(2),
        stockValue: inv.avgCost.mul(inv.quantity).toFixed(2),
        salePrice: sellPrice.toFixed(2),
        saleValue: sellPrice.mul(inv.quantity).toFixed(2),
      };
    });

    return { data, total, page, limit, totalCostValue: totalCostValue.toFixed(2) };
  }

  async adjustStock(dto: AdjustStockDto, userId?: string): Promise<StockMovement> {
    return this.db.$transaction(async (tx) => {
      const isPositive = dto.quantity > 0;
      if (isPositive) {
        await this.incrementStock(tx, [{ productId: dto.productId, quantity: dto.quantity }], MovementType.ADJUSTMENT, dto.reference, userId);
      } else {
        // adjustStock can leave stock negative, decrementStock throws if insufficient.
        // Wait, spec: "Los ajustes manuales (adjustStock) SÍ pueden dejar stock negativo a propósito".
        // So we can't use decrementStock for negative adjustments if it throws.
        // I will implement raw adjustment here.
        
        const inv = await tx.inventory.findUnique({ where: { productId: dto.productId } });
        if (!inv) {
          // Si no existe, crearlo negativo
          await tx.inventory.create({
            data: {
              productId: dto.productId,
              quantity: dto.quantity,
              avgCost: 0,
              version: 0,
            },
          });
        } else {
          const updated = await tx.inventory.updateMany({
            where: { productId: dto.productId, version: inv.version },
            data: { quantity: { increment: dto.quantity }, version: { increment: 1 } },
          });
          if (updated.count === 0) throw new StockConflictException(dto.productId);
        }

        await tx.stockMovement.create({
          data: {
            productId: dto.productId,
            type: MovementType.ADJUSTMENT,
            quantity: dto.quantity,
            unitCost: inv?.avgCost ?? 0,
            reference: dto.reference,
            userId,
          },
        });
      }

      const recent = await tx.stockMovement.findFirst({
        where: { productId: dto.productId, type: MovementType.ADJUSTMENT },
        orderBy: { createdAt: 'desc' },
      });
      return recent!;
    });
  }

  async purchaseStock(dto: PurchaseStockDto, userId?: string): Promise<StockMovement[]> {
    return this.db.$transaction(async (tx) => {
      await this.incrementStock(tx, dto.items, MovementType.PURCHASE, dto.reference, userId);
      
      const productIds = dto.items.map(i => i.productId);
      return tx.stockMovement.findMany({
        where: {
          productId: { in: productIds },
          type: MovementType.PURCHASE,
          // Limit to very recent if we want exact ones, or just return the last created for these products
          // A naive approach is getting latest 1 for each, but we can just return all for this tx if we had a tx id
          // For now, let's just fetch the ones we just inserted by taking N descending
        },
        orderBy: { createdAt: 'desc' },
        take: dto.items.length,
      });
    });
  }

  async productionStock(dto: ProductionStockDto, userId?: string): Promise<StockMovement[]> {
    return this.db.$transaction(async (tx) => {
      await this.incrementStock(tx, dto.items, MovementType.PRODUCTION, dto.reference, userId);
      
      const productIds = dto.items.map(i => i.productId);
      return tx.stockMovement.findMany({
        where: {
          productId: { in: productIds },
          type: MovementType.PRODUCTION,
        },
        orderBy: { createdAt: 'desc' },
        take: dto.items.length,
      });
    });
  }
}
