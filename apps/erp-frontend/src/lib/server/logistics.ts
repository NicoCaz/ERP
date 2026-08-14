import { and, desc, eq, gte, lte, sql } from 'drizzle-orm';
import { db, schema } from './db';
import { BusinessError } from './catalog';

type RouteStatus = (typeof schema.deliveryRouteStatusEnum.enumValues)[number];

export const RouteNotFoundError = () =>
  new BusinessError('Hoja de ruta no encontrada', 404, 'ROUTE_NOT_FOUND');
export const RouteNotModifiableError = () =>
  new BusinessError(
    'La hoja de ruta ya fue completada o cancelada y no admite cambios',
    409,
    'ROUTE_NOT_MODIFIABLE',
  );
export const OrderAlreadyInRouteError = (orderId: string) =>
  new BusinessError(`El pedido ${orderId} ya está asignado a otra hoja de ruta`, 409, 'ORDER_ALREADY_IN_ROUTE');
export const OrderNotConfirmedError = (orderId: string) =>
  new BusinessError(
    `El pedido ${orderId} no está confirmado y no puede asignarse a una hoja de ruta`,
    409,
    'ORDER_NOT_CONFIRMED',
  );

/** Parses a "YYYY-MM-DD" date-only string as local midnight, not UTC — `new
 * Date("2026-08-14")` parses as UTC midnight, which displays as the previous
 * day in any timezone behind UTC (e.g. Argentina, UTC-3). */
function parseLocalDate(dateStr: string): Date {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(y, m - 1, d);
}

function endOfDay(dateStr: string): Date {
  const d = new Date(dateStr);
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 23, 59, 59, 999));
}

export const driverService = {
  async findAll(activeOnly = true) {
    return db.query.drivers.findMany({
      where: activeOnly ? eq(schema.drivers.isActive, true) : undefined,
      orderBy: (d, { asc }) => asc(d.name),
    });
  },

  async create(data: { name: string; phone?: string }) {
    const [driver] = await db.insert(schema.drivers).values(data).returning();
    return driver;
  },

  async update(id: string, data: { name?: string; phone?: string; isActive?: boolean }) {
    const [driver] = await db
      .update(schema.drivers)
      .set({ ...data, updatedAt: new Date() })
      .where(eq(schema.drivers.id, id))
      .returning();
    return driver;
  },
};

export const deliveryRouteService = {
  async create(data: { date: string; driverId: string; vehiclePlate?: string; notes?: string }) {
    const [route] = await db
      .insert(schema.deliveryRoutes)
      .values({
        date: parseLocalDate(data.date),
        driverId: data.driverId,
        vehiclePlate: data.vehiclePlate,
        notes: data.notes,
        status: 'PENDING',
      })
      .returning();
    return route;
  },

  async findAll(filters: {
    page?: number;
    limit?: number;
    status?: string;
    from?: string;
    to?: string;
    driverId?: string;
  } = {}) {
    const { page = 1, limit = 50, status, from, to, driverId } = filters;
    const offset = (page - 1) * limit;

    const conditions = [];
    if (status) conditions.push(eq(schema.deliveryRoutes.status, status as RouteStatus));
    if (driverId) conditions.push(eq(schema.deliveryRoutes.driverId, driverId));
    if (from) conditions.push(gte(schema.deliveryRoutes.date, new Date(from)));
    if (to) conditions.push(lte(schema.deliveryRoutes.date, endOfDay(to)));
    const where = conditions.length ? and(...conditions) : undefined;

    const data = await db.query.deliveryRoutes.findMany({
      where,
      orderBy: desc(schema.deliveryRoutes.date),
      limit,
      offset,
      with: { driver: true, orders: { columns: { id: true } } },
    });
    const [{ value: total }] = await db
      .select({ value: sql<number>`count(*)::int` })
      .from(schema.deliveryRoutes)
      .where(where);

    return { data, total, page, limit };
  },

  async findById(id: string) {
    const route = await db.query.deliveryRoutes.findFirst({
      where: eq(schema.deliveryRoutes.id, id),
      with: { driver: true, orders: { with: { client: true } } },
    });
    if (!route) throw RouteNotFoundError();
    return route;
  },

  async updateStatus(id: string, status: RouteStatus) {
    return db.transaction(async (tx) => {
      const route = await tx.query.deliveryRoutes.findFirst({ where: eq(schema.deliveryRoutes.id, id) });
      if (!route) throw RouteNotFoundError();
      if (route.status === 'COMPLETED' || route.status === 'CANCELLED') throw RouteNotModifiableError();

      const [updated] = await tx
        .update(schema.deliveryRoutes)
        .set({ status, updatedAt: new Date() })
        .where(eq(schema.deliveryRoutes.id, id))
        .returning();

      if (status === 'COMPLETED') {
        await tx
          .update(schema.orders)
          .set({ status: 'DELIVERED', updatedAt: new Date() })
          .where(and(eq(schema.orders.deliveryRouteId, id), eq(schema.orders.status, 'CONFIRMED')));
      }

      return updated;
    });
  },

  async assignOrders(routeId: string, orderIds: string[]) {
    return db.transaction(async (tx) => {
      const route = await tx.query.deliveryRoutes.findFirst({ where: eq(schema.deliveryRoutes.id, routeId) });
      if (!route) throw RouteNotFoundError();
      if (route.status === 'COMPLETED' || route.status === 'CANCELLED') throw RouteNotModifiableError();

      for (const orderId of orderIds) {
        const order = await tx.query.orders.findFirst({ where: eq(schema.orders.id, orderId) });
        if (!order) continue;

        if (order.deliveryRouteId && order.deliveryRouteId !== routeId) throw OrderAlreadyInRouteError(orderId);
        if (order.status !== 'CONFIRMED') throw OrderNotConfirmedError(orderId);

        await tx
          .update(schema.orders)
          .set({ deliveryRouteId: routeId, updatedAt: new Date() })
          .where(eq(schema.orders.id, orderId));
      }

      return tx.query.deliveryRoutes.findFirst({
        where: eq(schema.deliveryRoutes.id, routeId),
        with: { orders: true },
      });
    });
  },

  async removeOrder(routeId: string, orderId: string) {
    const route = await db.query.deliveryRoutes.findFirst({ where: eq(schema.deliveryRoutes.id, routeId) });
    if (!route) throw RouteNotFoundError();
    if (route.status === 'COMPLETED' || route.status === 'CANCELLED') throw RouteNotModifiableError();

    await db
      .update(schema.orders)
      .set({ deliveryRouteId: null, updatedAt: new Date() })
      .where(eq(schema.orders.id, orderId));
  },
};
