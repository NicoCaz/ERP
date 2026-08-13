import { Injectable } from '@nestjs/common';
import { Prisma, OrderStatus, MovementType } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { InventoryService } from '../inventory/inventory.service';
import { LedgerService } from '../client/ledger.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderStatusDto } from './dto/update-order-status.dto';
import { CancelOrderDto } from './dto/cancel-order.dto';
import {
  OrderRequiresClientException,
  PaymentMismatchException,
  OrderNotCancellableException,
  OrderNotFoundException,
  PriceNotFoundException,
} from './exceptions/sales.exceptions';

interface ResolvedItem {
  productId: string;
  quantity: number;
  listPrice: Prisma.Decimal;
  unitPrice: Prisma.Decimal;
  unitCost: Prisma.Decimal;
  subtotal: Prisma.Decimal;
}

@Injectable()
export class OrderService {
  constructor(
    private readonly db: DatabaseService,
    private readonly inventoryService: InventoryService,
    private readonly ledgerService: LedgerService,
  ) {}

  async createOrder(dto: CreateOrderDto) {
    return this.db.$transaction(async (tx) => {
      // 1. Validaciones
      const client = await tx.client.findFirst({
        where: { id: dto.clientId, isActive: true },
      });
      if (!client) throw new OrderRequiresClientException();

      // 2. Resolver precios — B2B siempre usa tier "Mayorista"
      const mayoristaTier = await tx.priceTier.findFirst({ where: { name: 'Mayorista' } });
      const defaultTier = await tx.priceTier.findFirst({ where: { isDefault: true } });

      const priceTierId = dto.priceTierId ?? mayoristaTier?.id ?? client.priceTierId;

      const resolvedItems: ResolvedItem[] = [];
      for (const item of dto.items) {
        let listPrice: Prisma.Decimal | undefined;

        // a. Precio especial del cliente (máxima prioridad)
        const special = await tx.clientSpecialPrice.findUnique({
          where: {
            clientId_productId: { clientId: dto.clientId, productId: item.productId },
          },
        });
        if (special) listPrice = special.price;

        if (!listPrice && mayoristaTier) {
          // b. Precio en el tier Mayorista
          const tierPrice = await tx.productPrice.findUnique({
            where: {
              productId_priceTierId: { productId: item.productId, priceTierId: mayoristaTier.id },
            },
          });
          if (tierPrice) listPrice = tierPrice.price;
        }

        if (!listPrice && defaultTier) {
          // c. Fallback al tier default
          const defaultPrice = await tx.productPrice.findUnique({
            where: {
              productId_priceTierId: { productId: item.productId, priceTierId: defaultTier.id },
            },
          });
          if (defaultPrice) listPrice = defaultPrice.price;
        }

        if (!listPrice) {
          throw new PriceNotFoundException(item.productId, priceTierId);
        }

        // Override del DTO tiene prioridad
        const unitPrice = item.unitPrice !== undefined ? new Prisma.Decimal(item.unitPrice) : listPrice;
        const unitCost = await this.inventoryService.getAvgCost(tx, item.productId);

        resolvedItems.push({
          productId: item.productId,
          quantity: item.quantity,
          listPrice,
          unitPrice,
          unitCost,
          subtotal: unitPrice.mul(item.quantity),
        });
      }

      const total = resolvedItems.reduce((sum, i) => sum.add(i.subtotal), new Prisma.Decimal(0));

      // 3. Crear Order + Items
      const order = await tx.order.create({
        data: {
          clientId: dto.clientId,
          priceTierId,
          subtotal: total,
          total: total,
          status: (dto.status as any) || OrderStatus.PENDING,
          notes: dto.notes,
          items: {
            createMany: {
              data: resolvedItems.map(item => ({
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

      // 4. Descontar stock
      await this.inventoryService.decrementStock(
        tx,
        order.items.map(i => ({ productId: i.productId, quantity: i.quantity })),
        `order:${order.id}`,
      );

      // 5. Procesar pagos
      const paymentTotal = dto.payments.reduce(
        (sum, p) => sum.add(new Prisma.Decimal(p.amount)), new Prisma.Decimal(0)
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

        if (payment.method === 'ACCOUNT') {
          await this.ledgerService.charge(
            tx, dto.clientId, new Prisma.Decimal(payment.amount), order.id
          );
        }
      }

      return tx.order.findUnique({
        where: { id: order.id },
        include: { items: true, payments: true },
      });
    });
  }

  async cancelOrder(id: string, dto: CancelOrderDto) {
    return this.db.$transaction(async (tx) => {
      const order = await tx.order.findUnique({
        where: { id },
        include: { items: true, payments: true },
      });
      if (!order) throw new OrderNotFoundException();

      if (order.status !== OrderStatus.PENDING && order.status !== OrderStatus.CONFIRMED) {
        throw new OrderNotCancellableException();
      }

      // Devolver stock
      await this.inventoryService.incrementStock(
        tx,
        order.items.map(i => ({ productId: i.productId, quantity: i.quantity })),
        MovementType.RETURN,
        `cancel-order:${order.id}`
      );

      // Revertir deuda
      for (const payment of order.payments) {
        if (payment.method === 'ACCOUNT') {
          await this.ledgerService.creditNote(
            tx, order.clientId, payment.amount, order.id, dto.reason || 'Cancelación de pedido a cuenta'
          );
        }
      }

      return tx.order.update({
        where: { id },
        data: {
          status: OrderStatus.CANCELLED,
          deliveryRouteId: null, // Desasignar ruta si estaba
        },
      });
    });
  }

  async updateStatus(id: string, dto: UpdateOrderStatusDto) {
    const order = await this.db.order.findUnique({ where: { id } });
    if (!order) throw new OrderNotFoundException();
    
    // Status update without side effects
    return this.db.order.update({
      where: { id },
      data: { status: dto.status },
    });
  }

  async findAll(filters: { page?: number; limit?: number; status?: string; clientId?: string; from?: string; to?: string }) {
    const { page = 1, limit = 50, status, clientId, from, to } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.OrderWhereInput = {};
    if (status) where.status = status as any;
    if (clientId) where.clientId = clientId;
    if (from || to) {
      where.createdAt = {};
      if (from) where.createdAt.gte = new Date(from);
      if (to) where.createdAt.lte = new Date(to);
    }

    const [data, total] = await Promise.all([
      this.db.order.findMany({
        where,
        include: {
          client: true,
          payments: true,
        },
        skip,
        take: limit,
        orderBy: { createdAt: 'desc' },
      }),
      this.db.order.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async findById(id: string) {
    const order = await this.db.order.findUnique({
      where: { id },
      include: {
        items: {
          include: {
            product: true,
          },
        },
        payments: true,
        client: true,
      },
    });
    if (!order) throw new OrderNotFoundException();
    return order;
  }
}
