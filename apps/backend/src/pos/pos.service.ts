import { Injectable } from '@nestjs/common';
import { Prisma, OrderStatus, SalesChannel, CashSessionStatus } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { NoCashSessionOpenException, ConsumidorFinalNotFoundException } from './exceptions/pos.exceptions';
import { PaymentMismatchException, PriceNotFoundException } from '../sales/exceptions/sales.exceptions';

@Injectable()
export class PosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventoryService: InventoryService,
  ) {}

  async createSale(userId: string, dto: CreatePosSaleDto) {
    return this.db.$transaction(async (tx) => {
      // 1. Verificar sesión de caja abierta
      const session = await tx.cashSession.findFirst({
        where: { userId, status: CashSessionStatus.OPEN },
      });
      if (!session) throw new NoCashSessionOpenException();

      // 2. Obtener cliente Consumidor Final
      const consumidorFinal = await tx.client.findFirst({
        where: { cuit: '00000000000', isActive: true },
      });
      if (!consumidorFinal) throw new ConsumidorFinalNotFoundException();

      // 3. Obtener PriceTier default
      const defaultTier = await tx.priceTier.findFirst({ where: { isDefault: true } });
      if (!defaultTier) {
        throw new PriceNotFoundException('N/A', 'N/A');
      }

      // 4. Resolver precios (solo PriceTier default para POS local)
      const resolvedItems: Array<{
        productId: string;
        quantity: number;
        listPrice: Prisma.Decimal;
        unitPrice: Prisma.Decimal;
        unitCost: Prisma.Decimal;
        subtotal: Prisma.Decimal;
      }> = [];

      for (const item of dto.items) {
        const tierPrice = await tx.productPrice.findUnique({
          where: {
            productId_priceTierId: {
              productId: item.productId,
              priceTierId: defaultTier.id,
            },
          },
        });

        if (!tierPrice) {
          throw new PriceNotFoundException(item.productId, defaultTier.id);
        }

        const unitCost = await this.inventoryService.getAvgCost(tx, item.productId);

        resolvedItems.push({
          productId: item.productId,
          quantity: item.quantity,
          listPrice: tierPrice.price,
          unitPrice: tierPrice.price,
          unitCost,
          subtotal: tierPrice.price.mul(item.quantity),
        });
      }

      const total = resolvedItems.reduce(
        (sum, i) => sum.add(i.subtotal),
        new Prisma.Decimal(0),
      );

      // 5. Crear Order con channel LOCAL
      const order = await tx.order.create({
        data: {
          clientId: consumidorFinal.id,
          priceTierId: defaultTier.id,
          channel: SalesChannel.LOCAL,
          cashSessionId: session.id,
          subtotal: total,
          total,
          status: OrderStatus.CONFIRMED,
          items: {
            createMany: {
              data: resolvedItems.map((item) => ({
                productId: item.productId,
                quantity: item.quantity,
                listPrice: item.listPrice,
                unitPrice: item.unitPrice,
                unitCost: item.unitCost,
                subtotal: item.subtotal,
              })),
            },
          },
        },
        include: { items: true },
      });

      // 6. Descontar stock
      await this.inventoryService.decrementStock(
        tx,
        order.items.map((i) => ({ productId: i.productId, quantity: i.quantity })),
        `pos-sale:${order.id}`,
      );

      // 7. Procesar pagos
      const paymentTotal = dto.payments.reduce(
        (sum, p) => sum.add(new Prisma.Decimal(p.amount)),
        new Prisma.Decimal(0),
      );

      if (!paymentTotal.equals(total)) {
        throw new PaymentMismatchException(total, paymentTotal);
      }

      for (const payment of dto.payments) {
        await tx.payment.create({
          data: {
            orderId: order.id,
            method: payment.method,
            amount: new Prisma.Decimal(payment.amount),
          },
        });
      }

      return tx.order.findUnique({
        where: { id: order.id },
        include: {
          items: { include: { product: { select: { name: true, sku: true, barcode: true } } } },
          payments: true,
        },
      });
    });
  }

  async searchProducts(query: string) {
    const isBarcode = /^\d{8,13}$/.test(query);

    const where: Prisma.ProductWhereInput = {
      isActive: true,
    };

    if (isBarcode) {
      where.barcode = query;
    } else {
      where.OR = [
        { name: { contains: query, mode: 'insensitive' } },
        { sku: { contains: query, mode: 'insensitive' } },
      ];
    }

    const products = await this.db.product.findMany({
      where,
      take: 20,
      include: {
        inventory: { select: { quantity: true } },
        prices: {
          where: { priceTier: { isDefault: true } },
          select: { price: true },
        },
      },
    });

    return products.map((p) => ({
      id: p.id,
      name: p.name,
      sku: p.sku,
      barcode: p.barcode,
      unitLabel: p.unitLabel,
      stock: p.inventory?.quantity ?? 0,
      price: p.prices[0]?.price ?? null,
    }));
  }

  async findSalesBySession(sessionId: string, filters: { page?: number; limit?: number }) {
    const { page = 1, limit = 50 } = filters;
    const skip = (page - 1) * limit;

    const [data, total] = await Promise.all([
      this.db.order.findMany({
        where: { cashSessionId: sessionId },
        include: { items: { include: { product: true } }, payments: true },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.order.count({ where: { cashSessionId: sessionId } }),
    ]);

    return { data, total, page, limit };
  }
}
