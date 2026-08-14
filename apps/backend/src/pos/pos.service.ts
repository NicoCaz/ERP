import { Injectable } from '@nestjs/common';
import { Prisma, OrderStatus, SalesChannel, CashSessionStatus } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { InvoiceService } from '../arca/invoice.service';
import { CreatePosSaleDto } from './dto/create-pos-sale.dto';
import { NoCashSessionOpenException, ConsumidorFinalNotFoundException } from './exceptions/pos.exceptions';
import { PaymentMismatchException, PriceNotFoundException } from '../sales/exceptions/sales.exceptions';

@Injectable()
export class PosService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly invoiceService: InvoiceService,
  ) {}

  async createSale(userId: string, dto: CreatePosSaleDto) {
    const order = await this.db.$transaction(async (tx) => {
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
        description?: string;
        isStockManaged: boolean;
      }> = [];

      for (const item of dto.items) {
        let resolvedProductId = item.productId;

        // Monto suelto: buscar producto "Monto Ajuste"
        if (!resolvedProductId) {
          const montoAjuste = await tx.product.findUnique({ where: { sku: 'MONTO-AJUSTE' } });
          if (!montoAjuste) {
            throw new PriceNotFoundException('MONTO-AJUSTE', defaultTier.id);
          }
          resolvedProductId = montoAjuste.id;

          const price = new Prisma.Decimal(item.unitPrice ?? 0);
          resolvedItems.push({
            productId: resolvedProductId,
            quantity: item.quantity,
            listPrice: price,
            unitPrice: price,
            unitCost: new Prisma.Decimal(0),
            subtotal: price.mul(item.quantity),
            description: item.description,
            isStockManaged: false,
          });
          continue;
        }

        const product = await tx.product.findUnique({
          where: { id: resolvedProductId },
          select: { isStockManaged: true },
        });

        const tierPrice = await tx.productPrice.findUnique({
          where: {
            productId_priceTierId: {
              productId: resolvedProductId,
              priceTierId: defaultTier.id,
            },
          },
        });

        if (!tierPrice) {
          throw new PriceNotFoundException(resolvedProductId, defaultTier.id);
        }

        const finalPrice = item.unitPrice !== undefined
          ? new Prisma.Decimal(item.unitPrice)
          : tierPrice.price;

        const unitCost = await this.inventoryService.getAvgCost(tx, resolvedProductId);

        resolvedItems.push({
          productId: resolvedProductId,
          quantity: item.quantity,
          listPrice: tierPrice.price,
          unitPrice: finalPrice,
          unitCost,
          subtotal: finalPrice.mul(item.quantity),
          description: item.description,
          isStockManaged: product?.isStockManaged ?? true,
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
                description: item.description,
              })),
            },
          },
        },
        include: { items: true },
      });

      // 6. Descontar stock (solo productos con gestión de stock)
      const stockItems = resolvedItems
        .filter((i) => i.isStockManaged)
        .map((i) => ({ productId: i.productId, quantity: i.quantity }));

      if (stockItems.length > 0) {
        await this.inventoryService.decrementStock(tx, stockItems, `pos-sale:${order.id}`, userId);
      }

      // 7. Procesar pagos (montos base, deben cubrir el total del pedido)
      const paymentTotal = dto.payments.reduce(
        (sum, p) => sum.add(new Prisma.Decimal(p.amount)),
        new Prisma.Decimal(0),
      );

      if (!paymentTotal.equals(total)) {
        throw new PaymentMismatchException(total, paymentTotal);
      }

      // 8. Recargo por tarjeta: se suma sobre el monto base de esos pagos
      const settings = await tx.settings.findFirst();
      const surchargePercent = settings?.cardSurchargePercent ?? new Prisma.Decimal(0);

      for (const payment of dto.payments) {
        const baseAmount = new Prisma.Decimal(payment.amount);
        const surcharge = payment.method === 'CARD'
          ? baseAmount.mul(surchargePercent).div(100)
          : new Prisma.Decimal(0);

        await tx.payment.create({
          data: {
            orderId: order.id,
            method: payment.method,
            amount: baseAmount.add(surcharge),
            surcharge,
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

    if (dto.emitInvoice && order) {
      const invoice = await this.invoiceService.emitFacturaC(order.id);
      return { ...order, invoice };
    }

    return order;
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

    return products.map((p) => {
      const stock = p.inventory?.quantity ?? 0;
      return {
        id: p.id,
        name: p.name,
        sku: p.sku,
        barcode: p.barcode,
        unitLabel: p.unitLabel,
        imageUrl: p.imageUrl,
        stock,
        minStock: p.minStock,
        isLowStock: p.minStock > 0 && stock < p.minStock,
        price: p.prices[0]?.price ?? null,
      };
    });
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
