# Feature Spec: SalesModule

## Propósito

El **orquestador** del sistema. Maneja el ciclo de vida completo de las ventas B2B de la distribuidora, las hojas de ruta de distribución, repartidores y gastos operativos.

Es el único módulo que coordina **transacciones distribuidas** usando `prisma.$transaction()`, pasando el contexto transaccional (`tx`) a los servicios de `InventoryModule` y `ClientModule`.

## Modelos que Posee

- `Order`
- `OrderItem`
- `Payment`
- `DeliveryRoute`
- `Driver`
- `Expense`

## Dependencias

- **Importa:** `InventoryModule` (InventoryService), `ClientModule` (LedgerService).
- **Exporta:** Nada. Es hoja del grafo de dependencias.

---

## API Endpoints

### Pedidos / Ventas

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `POST` | `/api/orders` | Crear pedido B2B | `CreateOrderDto` | `Order & { items, payments }` |
| `GET` | `/api/orders` | Listar pedidos (paginado, filtros) | Query: `?page, ?limit, ?status, ?clientId, ?from, ?to` | `{ data: Order[], total }` |
| `GET` | `/api/orders/:id` | Detalle completo del pedido | — | `Order & { items, payments, client }` |
| `PATCH` | `/api/orders/:id/status` | Cambiar estado del pedido | `UpdateOrderStatusDto` | `Order` |
| `POST` | `/api/orders/:id/cancel` | Cancelar pedido (revierte stock y deuda) | `CancelOrderDto` | `Order` |

### Hojas de Ruta

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `POST` | `/api/delivery-routes` | Crear hoja de ruta | `CreateDeliveryRouteDto` | `DeliveryRoute` |
| `GET` | `/api/delivery-routes` | Listar rutas (paginado, filtros) | Query: `?page, ?limit, ?status, ?from, ?to, ?driverId` | `{ data: DeliveryRoute[], total }` |
| `GET` | `/api/delivery-routes/:id` | Detalle con pedidos asignados | — | `DeliveryRoute & { orders }` |
| `PATCH` | `/api/delivery-routes/:id/status` | Cambiar estado de ruta | `UpdateRouteStatusDto` | `DeliveryRoute` |
| `POST` | `/api/delivery-routes/:id/orders` | Asignar pedidos a ruta | `AssignOrdersDto` | `DeliveryRoute & { orders }` |
| `DELETE` | `/api/delivery-routes/:id/orders/:orderId` | Quitar pedido de ruta | — | `204 No Content` |

### Repartidores

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/drivers` | Listar repartidores | Query: `?active` | `Driver[]` |
| `POST` | `/api/drivers` | Crear repartidor | `CreateDriverDto` | `Driver` |
| `PATCH` | `/api/drivers/:id` | Actualizar (nombre, teléfono, isActive) | `UpdateDriverDto` | `Driver` |

### Gastos Operativos

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `POST` | `/api/expenses` | Registrar gasto | `CreateExpenseDto` | `Expense` |
| `GET` | `/api/expenses` | Listar gastos (paginado, filtros) | Query: `?page, ?limit, ?category, ?from, ?to, ?status` | `{ data: Expense[], total }` |
| `POST` | `/api/expenses/:id/cancel` | Anular gasto (`status=CANCELLED`) | — | `Expense` |

---

## DTOs

### CreateOrderDto

```typescript
class CreateOrderDto {
  @IsUUID()
  clientId: string;

  @IsOptional()
  @IsUUID()
  priceTierId?: string; // Se hereda del cliente o del PriceTier default

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreateOrderItemDto)
  @ArrayMinSize(1)
  items: CreateOrderItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreatePaymentDto)
  @ArrayMinSize(1)
  payments: CreatePaymentDto[];

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}

class CreateOrderItemDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitPrice?: number; // Override manual del vendedor
}

class CreatePaymentDto {
  @IsEnum(PaymentMethod)
  method: 'CASH' | 'CARD' | 'TRANSFER' | 'ACCOUNT';

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}
```

### UpdateOrderStatusDto

```typescript
class UpdateOrderStatusDto {
  @IsEnum(OrderStatus)
  status: 'PENDING' | 'CONFIRMED' | 'DELIVERED' | 'CANCELLED';
}
```

> **Nota:** Para cancelar, usar el endpoint dedicado `POST /api/orders/:id/cancel` que maneja la reversión de stock y deuda.

### CancelOrderDto

```typescript
class CancelOrderDto {
  @IsOptional()
  @IsString()
  @MaxLength(500)
  reason?: string;
}
```

### CreateDeliveryRouteDto

```typescript
class CreateDeliveryRouteDto {
  @IsDateString()
  date: string;

  @IsUUID()
  driverId: string;

  @IsOptional()
  @IsString()
  @MaxLength(20)
  vehiclePlate?: string;

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
```

### UpdateRouteStatusDto

```typescript
class UpdateRouteStatusDto {
  @IsEnum(DeliveryRouteStatus)
  status: 'PENDING' | 'IN_PROGRESS' | 'COMPLETED' | 'CANCELLED';
}
```

### CreateDriverDto / UpdateDriverDto

```typescript
class CreateDriverDto {
  @IsString()
  @MinLength(2)
  @MaxLength(100)
  name: string;

  @IsOptional()
  @IsString()
  @MaxLength(30)
  phone?: string;
}

class UpdateDriverDto {
  @IsOptional() @IsString() @MinLength(2) @MaxLength(100)
  name?: string;

  @IsOptional() @IsString() @MaxLength(30)
  phone?: string;

  @IsOptional() @IsBoolean()
  isActive?: boolean;
}
```

### CreateExpenseDto

```typescript
class CreateExpenseDto {
  @IsEnum(ExpenseCategory)
  category: 'FUEL' | 'UTILITIES' | 'RENT' | 'SALARIES' | 'MAINTENANCE' | 'OTHER';

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description: string;

  @IsOptional()
  @IsDateString()
  date?: string; // default: hoy. Permite carga retroactiva
}
```

### AssignOrdersDto

```typescript
class AssignOrdersDto {
  @IsArray()
  @IsUUID('4', { each: true })
  @ArrayMinSize(1)
  orderIds: string[];
}
```

---

## Servicios

### OrderService (PRINCIPAL — Orquestador)

```typescript
class OrderService {
  /**
   * Crea un pedido completo dentro de una transacción Prisma.
   * Orquesta: resolución de precios → creación de order → descuento de stock → pagos → ledger.
   */
  createOrder(dto: CreateOrderDto): Promise<Order>;

  /**
   * Cancela un pedido, revirtiendo stock y deuda dentro de una transacción.
   */
  cancelOrder(id: string, dto: CancelOrderDto): Promise<Order>;

  /**
   * Actualiza el estado de un pedido (sin efectos secundarios).
   */
  updateStatus(id: string, dto: UpdateOrderStatusDto): Promise<Order>;

  /**
   * Consultas.
   */
  findAll(filters: OrderFilterParams): Promise<PaginatedResult<Order>>;
  findById(id: string): Promise<Order>;
}
```

### DriverService / ExpenseService

CRUD simples, sin lógica de negocio:

```typescript
class DriverService {
  findAll(activeOnly?: boolean): Promise<Driver[]>;
  create(dto: CreateDriverDto): Promise<Driver>;
  update(id: string, dto: UpdateDriverDto): Promise<Driver>;
}

class ExpenseService {
  create(dto: CreateExpenseDto): Promise<Expense>;
  findAll(filters: ExpenseFilterParams): Promise<PaginatedResult<Expense>>;
  /**
   * Anula un gasto mal cargado. Nunca hard delete.
   * status ACTIVE → CANCELLED. Ya cancelado → ExpenseNotCancellableException.
   */
  cancel(id: string): Promise<Expense>;
}
```
### DeliveryRouteService

```typescript
class DeliveryRouteService {
  create(dto: CreateDeliveryRouteDto): Promise<DeliveryRoute>;
  findAll(filters: RouteFilterParams): Promise<PaginatedResult<DeliveryRoute>>;
  findById(id: string): Promise<DeliveryRoute>;
  updateStatus(id: string, dto: UpdateRouteStatusDto): Promise<DeliveryRoute>;
  assignOrders(routeId: string, dto: AssignOrdersDto): Promise<DeliveryRoute>;
  removeOrder(routeId: string, orderId: string): Promise<void>;
}
```

---

## Flujo Transaccional — Crear Pedido

Este es el flujo más crítico del sistema. **Toda la operación ocurre dentro de un `prisma.$transaction()`.**

```
┌──────────────────────────────────────────────────────────────────┐
│                    prisma.$transaction(async (tx) => {           │
│                                                                  │
│  PASO 1: VALIDACIONES PREVIAS                                    │
│  ├── Verificar clientId existe y está activo                     │
│  └── Validar que todos los productIds existen y están activos    │
│                                                                  │
│  PASO 2: RESOLUCIÓN DE PRECIOS Y COSTOS                          │
│  ├── Para cada item, resolver listPrice (siempre, por cascada):  │
│  │   1. ClientSpecialPrice                                       │
│  │   2. ProductPrice del PriceTier del cliente                   │
│  │   3. ProductPrice del PriceTier default                       │
│  ├── unitPrice = override del DTO si vino, sino listPrice        │
│  ├── unitCost = inventoryService.getAvgCost(tx, productId)       │
│  └── Calcular subtotales y total (sobre unitPrice)               │
│                                                                  │
│  PASO 3: CREAR ORDER + ORDER ITEMS                               │
│  ├── tx.order.create(...)  status = PENDING                      │
│  └── tx.orderItem.createMany(...)                                │
│                                                                  │
│  PASO 4: DESCONTAR STOCK (reserva al crear el draft)             │
│  ├── inventoryService.decrementStock(tx, items)                  │
│  ├── → Aplica optimistic locking                                 │
│  └── → Crea StockMovements — NO se vuelve a tocar en updateStatus│
│                                                                  │
│  PASO 5: PROCESAR PAGOS                                          │
│  ├── tx.payment.createMany(...)                                  │
│  ├── Validar: sum(payments.amount) === order.total               │
│  └── Si algún payment.method === 'ACCOUNT':                      │
│      └── ledgerService.charge(tx, clientId, amount, orderId)     │
│                                                                  │
│  ROLLBACK automático si cualquier paso falla                     │
│  })                                                              │
└──────────────────────────────────────────────────────────────────┘
```

### Pseudocódigo

```typescript
async createOrder(dto: CreateOrderDto): Promise<Order> {
  return this.prisma.$transaction(async (tx) => {
    // ── Paso 1: Validaciones ──
    const client = await tx.client.findFirst({
      where: { id: dto.clientId, isActive: true },
    });
    if (!client) throw new OrderRequiresClientException();

    // ── Paso 2: Resolver precios ──
    const resolvedItems = await this.resolveItemPrices(tx, dto);
    const total = resolvedItems.reduce((sum, i) => sum.add(i.subtotal), new Decimal(0));

    // ── Paso 3: Crear Order + Items ──
    const order = await tx.order.create({
      data: {
        clientId: dto.clientId,
        priceTierId: resolvedPriceTierId,
        subtotal: total,
        total: total,
        status: 'PENDING',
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

    // ── Paso 4: Descontar stock ──
    await this.inventoryService.decrementStock(
      tx,
      order.items.map(i => ({ productId: i.productId, quantity: i.quantity })),
      `order:${order.id}`,
    );

    // ── Paso 5: Procesar pagos ──
    const paymentTotal = dto.payments.reduce(
      (sum, p) => sum.add(new Decimal(p.amount)), new Decimal(0),
    );

    if (!paymentTotal.eq(total)) {
      throw new PaymentMismatchException(total, paymentTotal);
    }

    for (const payment of dto.payments) {
      await tx.payment.create({
        data: {
          orderId: order.id,
          method: payment.method,
          amount: new Decimal(payment.amount),
        },
      });

      if (payment.method === 'ACCOUNT') {
        await this.ledgerService.charge(
          tx, dto.clientId, new Decimal(payment.amount), order.id,
        );
      }
    }

    return order;
  });
}
```

---

## Flujo de Cancelación

```
┌──────────────────────────────────────────────────────────────────┐
│                    prisma.$transaction(async (tx) => {           │
│                                                                  │
│  1. Verificar que el Order es cancelable                         │
│     → Solo PENDING o CONFIRMED. DELIVERED no se cancela.         │
│                                                                  │
│  2. Devolver stock                                               │
│     → inventoryService.incrementStock(tx, items, RETURN)         │
│     → Crea StockMovements tipo RETURN                            │
│                                                                  │
│  3. Revertir deuda (si hubo pago ACCOUNT)                        │
│     → ledgerService.creditNote(tx, clientId, amount, orderId)    │
│                                                                  │
│  4. Marcar Order.status = CANCELLED                              │
│     → y desasignar de la ruta: deliveryRouteId = null            │
│  })                                                              │
└──────────────────────────────────────────────────────────────────┘

> Al cancelar, si el pedido estaba en una hoja de ruta se lo **desasigna** (`deliveryRouteId = null`) dentro de la misma transacción, para no dejar un pedido CANCELLED colgado de una ruta.
```

---

## Resolución de Precios — Cascada de Prioridad

```typescript
private async resolveItemPrices(
  tx: PrismaTransaction,
  dto: CreateOrderDto,
): Promise<ResolvedItem[]> {
  // Tier del pedido: el del DTO, sino el del cliente (obligatorio en Client).
  let priceTierId = dto.priceTierId;
  if (!priceTierId) {
    const client = await tx.client.findUniqueOrThrow({
      where: { id: dto.clientId },
    });
    priceTierId = client.priceTierId;
  }

  // Tier default: fallback por-producto cuando el tier del pedido no tiene precio.
  const defaultTier = await tx.priceTier.findFirst({ where: { isDefault: true } });

  const resolved: ResolvedItem[] = [];

  for (const item of dto.items) {
    // ── listPrice: SIEMPRE se resuelve por cascada (aunque haya override) ──
    let listPrice: Decimal | undefined;

    // 1. Precio especial del cliente
    const special = await tx.clientSpecialPrice.findUnique({
      where: {
        clientId_productId: { clientId: dto.clientId, productId: item.productId },
      },
    });
    if (special) listPrice = special.price;

    if (!listPrice) {
      // 2. Precio en el tier del pedido
      const tierPrice = await tx.productPrice.findUnique({
        where: {
          productId_priceTierId: { productId: item.productId, priceTierId },
        },
      });
      if (tierPrice) {
        listPrice = tierPrice.price;
      } else if (defaultTier && defaultTier.id !== priceTierId) {
        // 3. Fallback: precio en el tier default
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
    }

    // ── unitPrice: override manual del vendedor, sino el de lista ──
    const unitPrice = item.unitPrice !== undefined
      ? new Decimal(item.unitPrice)
      : listPrice;

    // ── unitCost: snapshot del costo promedio (WAC) al momento de la venta ──
    const unitCost = await this.inventoryService.getAvgCost(tx, item.productId);

    resolved.push({
      productId: item.productId,
      quantity: item.quantity,
      listPrice,
      unitPrice,
      unitCost,
      subtotal: unitPrice.mul(item.quantity),
    });
  }

  return resolved;
}
```

---

## Reglas de Negocio

### Pedidos

1. **Cliente obligatorio:** Todo pedido requiere `clientId` de un cliente activo → `OrderRequiresClientException` (HTTP 400).
2. **Pagos deben cuadrar:** `sum(payments.amount) !== order.total` → `PaymentMismatchException` (HTTP 400). Incluye `expected` y `received`.
3. **Cancelación limitada:** Solo pedidos en `PENDING` o `CONFIRMED` son cancelables → `OrderNotCancellableException` (HTTP 409).
4. **DELIVERED inmutable:** Un pedido `DELIVERED` no se puede cancelar (requiere nota de crédito manual vía `ClientModule`).
5. **Status inicial PENDING (draft):** Los pedidos se crean en `PENDING`. Pasan a `CONFIRMED` / `DELIVERED` vía `updateStatus` (sin efectos secundarios de stock/ledger).
6. **Stock al crear el draft (decisión explícita):** El stock se descuenta en el momento de `POST /api/orders` (creación del draft `PENDING`), no al confirmar ni al entregar. Es una **reserva**: la mercadería sale del disponible apenas se arma el pedido. Si se cancela (`PENDING`/`CONFIRMED`), el stock vuelve con `RETURN`.
7. **Descuentos siempre visibles:** `OrderItem.listPrice` se resuelve y congela SIEMPRE por la cascada, incluso cuando el vendedor pisa el precio con `unitPrice`. El descuento aplicado = `listPrice - unitPrice`.
8. **Costo congelado:** `OrderItem.unitCost` es snapshot del `avgCost` al momento de la venta (paso 2, resolución de precios) y es la **fuente autoritativa** del margen en reportes. El `unitCost` del `StockMovement` tipo SALE es solo auditoría y, bajo una compra concurrente entre el paso 2 y el 4, podría diferir por centavos; no se usa para márgenes. El margen histórico nunca cambia retroactivamente.

### Hojas de Ruta

9. **Solo CONFIRMED:** Solo pedidos con `status=CONFIRMED` pueden asignarse a una ruta.
10. **Ruta terminada es inmutable:** Una ruta en `COMPLETED` o `CANCELLED` no admite cambios → `RouteNotModifiableException` (HTTP 409).
11. **Un pedido, una ruta:** Un pedido solo puede estar en una ruta a la vez. Al cancelar un pedido asignado, se lo desasigna de la ruta (`deliveryRouteId = null`) en la misma transacción.

### Gastos

12. **Anular, no borrar:** Un gasto mal cargado se anula con `POST /expenses/:id/cancel` (`status=CANCELLED`). Nunca DELETE físico → `ExpenseNotCancellableException` (HTTP 409) si ya estaba cancelado.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Cuándo se lanza |
|-----------|------------|-----------------|
| `OrderRequiresClientException` | 400 | Pedido sin clientId válido/activo |
| `PaymentMismatchException` | 400 | Suma de pagos ≠ total del pedido |
| `OrderNotCancellableException` | 409 | Cancelar un pedido DELIVERED o CANCELLED |
| `OrderNotFoundException` | 404 | Pedido no encontrado |
| `PriceNotFoundException` | 404 | Producto sin precio en el tier requerido |
| `RouteNotModifiableException` | 409 | Modificar ruta COMPLETED o CANCELLED |
| `OrderAlreadyInRouteException` | 409 | Pedido ya asignado a otra ruta |
| `ExpenseNotFoundException` | 404 | Gasto no encontrado |
| `ExpenseNotCancellableException` | 409 | Anular un gasto ya CANCELLED |

---

## Swagger/OpenAPI

- `@ApiTags('Ventas')` en `OrderController`
- `@ApiTags('Hojas de Ruta')` en `DeliveryRouteController`
- Documentar el flujo transaccional en la descripción de `POST /api/orders`
- Incluir los posibles errores 400/409 en cada endpoint con `@ApiResponse()`
