import { Injectable } from '@nestjs/common';
import { DeliveryRouteStatus, OrderStatus, Prisma } from '@sede/database';
import { DatabaseService } from '../database/database.service';
import { CreateDeliveryRouteDto } from './dto/create-delivery-route.dto';
import { UpdateRouteStatusDto } from './dto/update-route-status.dto';
import { AssignOrdersDto } from './dto/assign-orders.dto';
import {
  RouteNotFoundException,
  RouteNotModifiableException,
  OrderAlreadyInRouteException,
  OrderNotConfirmedException,
} from './exceptions/sales.exceptions';

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

@Injectable()
export class DeliveryRouteService {
  constructor(private readonly db: DatabaseService) {}

  async create(dto: CreateDeliveryRouteDto) {
    return this.db.deliveryRoute.create({
      data: {
        date: new Date(dto.date),
        driverId: dto.driverId,
        vehiclePlate: dto.vehiclePlate,
        notes: dto.notes,
        status: DeliveryRouteStatus.PENDING,
      },
    });
  }

  async findAll(filters: { page?: number; limit?: number; status?: string; from?: string; to?: string; driverId?: string }) {
    const { page = 1, limit = 50, status, from, to, driverId } = filters;
    const skip = (page - 1) * limit;

    const where: Prisma.DeliveryRouteWhereInput = {};
    if (status) where.status = status as any;
    if (driverId) where.driverId = driverId;
    if (from || to) {
      where.date = {};
      if (from) where.date.gte = new Date(from);
      if (to) where.date.lte = endOfDay(to);
    }

    const [data, total] = await Promise.all([
      this.db.deliveryRoute.findMany({
        where,
        skip,
        take: limit,
        orderBy: { date: 'desc' },
        include: { driver: true, _count: { select: { orders: true } } },
      }),
      this.db.deliveryRoute.count({ where }),
    ]);

    return { data, total, page, limit };
  }

  async findById(id: string) {
    const route = await this.db.deliveryRoute.findUnique({
      where: { id },
      include: {
        driver: true,
        orders: {
          include: { client: true },
        },
      },
    });
    if (!route) throw new RouteNotFoundException();
    return route;
  }

  async updateStatus(id: string, dto: UpdateRouteStatusDto) {
    return this.db.$transaction(async (tx) => {
      const route = await tx.deliveryRoute.findUnique({ where: { id } });
      if (!route) throw new RouteNotFoundException();

      if (route.status === DeliveryRouteStatus.COMPLETED || route.status === DeliveryRouteStatus.CANCELLED) {
        throw new RouteNotModifiableException();
      }

      const updated = await tx.deliveryRoute.update({
        where: { id },
        data: { status: dto.status as DeliveryRouteStatus },
      });

      if (dto.status === DeliveryRouteStatus.COMPLETED) {
        await tx.order.updateMany({
          where: { deliveryRouteId: id, status: OrderStatus.CONFIRMED },
          data: { status: OrderStatus.DELIVERED },
        });
      }

      return updated;
    });
  }

  async assignOrders(routeId: string, dto: AssignOrdersDto) {
    return this.db.$transaction(async (tx) => {
      const route = await tx.deliveryRoute.findUnique({ where: { id: routeId } });
      if (!route) throw new RouteNotFoundException();

      if (route.status === DeliveryRouteStatus.COMPLETED || route.status === DeliveryRouteStatus.CANCELLED) {
        throw new RouteNotModifiableException();
      }

      for (const orderId of dto.orderIds) {
        const order = await tx.order.findUnique({ where: { id: orderId } });
        if (!order) continue; // Or throw error, but we skip to be safe if client deleted it? Spec says just assign.

        if (order.deliveryRouteId && order.deliveryRouteId !== routeId) {
          throw new OrderAlreadyInRouteException(orderId);
        }

        if (order.status !== OrderStatus.CONFIRMED) {
          throw new OrderNotConfirmedException(orderId);
        }

        await tx.order.update({
          where: { id: orderId },
          data: { deliveryRouteId: routeId },
        });
      }

      return tx.deliveryRoute.findUnique({
        where: { id: routeId },
        include: { orders: true },
      });
    });
  }

  async removeOrder(routeId: string, orderId: string) {
    const route = await this.db.deliveryRoute.findUnique({ where: { id: routeId } });
    if (!route) throw new RouteNotFoundException();

    if (route.status === DeliveryRouteStatus.COMPLETED || route.status === DeliveryRouteStatus.CANCELLED) {
      throw new RouteNotModifiableException();
    }

    await this.db.order.update({
      where: { id: orderId },
      data: { deliveryRouteId: null },
    });
  }
}
