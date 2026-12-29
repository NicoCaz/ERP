import { and, eq, ilike, inArray, ne, or, sql, type Column, type SQL } from 'drizzle-orm';
import { db, schema, type Tx } from './db';
import { BusinessError } from './catalog';
import { parseLocalDate } from './date';

type RouteStatus = (typeof schema.deliveryRouteStatusEnum.enumValues)[number];

export const RouteNotFoundError = () =>
  new BusinessError('Hoja de ruta no encontrada', 404, 'ROUTE_NOT_FOUND');
export const RouteNotModifiableError = () =>
  new BusinessError(
    'La hoja de ruta ya fue completada o cancelada y no admite cambios',
    409,
    'ROUTE_NOT_MODIFIABLE',
  );

// Locks the route row for the rest of the transaction, so a concurrent complete/cancel
// cannot slip in between this check and the caller's writes.
async function assertModifiable(tx: Tx, routeId: string) {
  const [route] = await tx
    .select({ status: schema.deliveryRoutes.status })
    .from(schema.deliveryRoutes)
    .where(eq(schema.deliveryRoutes.id, routeId))
    .for('update');
  if (!route) throw RouteNotFoundError();
  if (route.status === 'COMPLETED' || route.status === 'CANCELLED') throw RouteNotModifiableError();
}

async function assignOrdersTx(tx: Tx, routeId: string, orderIds: string[]) {
  for (const orderId of orderIds) {
    // Lock the order row so a concurrent cancel or another route assignment waits for this one.
    const [order] = await tx
      .select({ status: schema.orders.status, deliveryRouteId: schema.orders.deliveryRouteId })
      .from(schema.orders)
      .where(eq(schema.orders.id, orderId))
      .for('update');
    if (!order) continue;

    if (order.deliveryRouteId && order.deliveryRouteId !== routeId) throw new BusinessError(`El pedido ${orderId} ya está asignado a otra hoja de ruta`, 409, 'ORDER_ALREADY_IN_ROUTE');
    if (order.status !== 'CONFIRMED') throw new BusinessError(
      `El pedido ${orderId} no está confirmado y no puede asignarse a una hoja de ruta`,
      409,
      'ORDER_NOT_CONFIRMED',
    );

    await tx
      .update(schema.orders)
      .set({ deliveryRouteId: routeId, updatedAt: new Date() })
      .where(eq(schema.orders.id, orderId));
  }
}

export const driverService = {
  async findAll() {
    return db.query.drivers.findMany({ orderBy: (d, { asc }) => asc(d.name) });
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
  async create(
    data: { date: string; driverId: string; vehiclePlate?: string; notes?: string },
    orderIds: string[] = [],
  ) {
    return db.transaction(async (tx) => {
      const [route] = await tx
        .insert(schema.deliveryRoutes)
        .values({
          date: parseLocalDate(data.date),
          driverId: data.driverId,
          vehiclePlate: data.vehiclePlate,
          notes: data.notes,
          status: 'PENDING',
        })
        .returning();
      await assignOrdersTx(tx, route.id, orderIds);
      return route;
    });
  },

  /** `order` = column key (unknown/empty = date); `desc` defaults to newest first. */
  async findAll(filters: { page?: number; limit?: number; search?: string; order?: string; desc?: boolean } = {}) {
    const { page = 1, limit = 50, search, order = '', desc = true } = filters;
    const offset = (page - 1) * limit;

    // Driver name or plate.
    const where = search
      ? or(
          ilike(schema.deliveryRoutes.vehiclePlate, `%${search}%`),
          inArray(
            schema.deliveryRoutes.driverId,
            db.select({ id: schema.drivers.id }).from(schema.drivers).where(ilike(schema.drivers.name, `%${search}%`)),
          ),
        )
      : undefined;

    const data = await db.query.deliveryRoutes.findMany({
      where,
      orderBy: (r) => {
        // Relational orderBy re-aliases every Column to the root table: inner tables use raw SQL.
        const sorts: Record<string, SQL | Column> = {
          driver: sql`(select d."name" from "Driver" d where d."id" = ${r.driverId})`,
          plate: r.vehiclePlate,
          orders: sql`(select count(*) from "Order" o where o."deliveryRouteId" = ${r.id})`,
          status: r.status,
        };
        const dir = sql.raw(desc ? 'desc' : 'asc');
        const key = Object.hasOwn(sorts, order) ? sorts[order] : r.date;
        return [sql`${key} ${dir} nulls last`, sql`${r.id} ${dir}`];
      },
      limit,
      offset,
      with: { driver: true, orders: { columns: { id: true } } },
    });
    const total = await db.$count(schema.deliveryRoutes, where);

    return { data, total, page, limit };
  },

  async findById(id: string) {
    const route = await db.query.deliveryRoutes.findFirst({
      where: eq(schema.deliveryRoutes.id, id),
      with: {
        driver: true,
        orders: {
          orderBy: (o, { asc }) => asc(o.orderNumber),
          with: { client: true, payments: true, items: { with: { product: { columns: { name: true } } } } },
        },
      },
    });
    if (!route) throw RouteNotFoundError();
    return route;
  },

  async updateStatus(id: string, status: RouteStatus) {
    return db.transaction(async (tx) => {
      await assertModifiable(tx, id);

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

      // Release undelivered orders so they show up again as unassigned.
      if (status === 'CANCELLED') {
        await tx
          .update(schema.orders)
          .set({ deliveryRouteId: null, updatedAt: new Date() })
          .where(and(eq(schema.orders.deliveryRouteId, id), ne(schema.orders.status, 'DELIVERED')));
      }

      return updated;
    });
  },

  async assignOrders(routeId: string, orderIds: string[]) {
    return db.transaction(async (tx) => {
      await assertModifiable(tx, routeId);
      await assignOrdersTx(tx, routeId, orderIds);

      return tx.query.deliveryRoutes.findFirst({
        where: eq(schema.deliveryRoutes.id, routeId),
        with: { orders: true },
      });
    });
  },

  async removeOrder(routeId: string, orderId: string) {
    return db.transaction(async (tx) => {
      await assertModifiable(tx, routeId);

      const removed = await tx
        .update(schema.orders)
        .set({ deliveryRouteId: null, updatedAt: new Date() })
        .where(and(eq(schema.orders.id, orderId), eq(schema.orders.deliveryRouteId, routeId)))
        .returning({ id: schema.orders.id });
      if (removed.length === 0)
        throw new BusinessError('El pedido no pertenece a esta hoja de ruta', 409, 'ORDER_NOT_IN_ROUTE');
    });
  },
};
