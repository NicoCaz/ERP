# Feature Spec: SalesModule

## Propósito

El **orquestador** del sistema. Maneja el ciclo de vida completo de las ventas (B2C por POS y B2B por distribuidora), las sesiones de caja del punto de venta, y las hojas de ruta de distribución.

Es el único módulo que coordina **transacciones distribuidas** usando `prisma.$transaction()`, pasando el contexto transaccional (`tx`) a los servicios de `InventoryModule` y `ClientModule`.

## Modelos que Posee

- `Order`
- `OrderItem`
- `Payment`
- `CashSession`
- `CashMovement`
- `DeliveryRoute`

## Dependencias

- **Importa:** `InventoryModule` (InventoryService), `ClientModule` (LedgerService, ClientService), `CatalogModule` (CatalogService).
- **Exporta:** Nada. Es hoja del grafo de dependencias.

---

## API Endpoints

### Pedidos / Ventas

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `POST` | `/api/orders` | Crear pedido (B2B o B2C) | `CreateOrderDto` | `Order & { items, payments }` |
| `GET` | `/api/orders` | Listar pedidos (paginado, filtros) | Query: `?page, ?limit, ?channel, ?status, ?clientId, ?from, ?to` | `{ data: Order[], total }` |
| `GET` | `/api/orders/:id` | Detalle completo del pedido | — | `Order & { items, payments, client }` |
| `PATCH` | `/api/orders/:id/status` | Cambiar estado del pedido | `UpdateOrderStatusDto` | `Order` |
| `POST` | `/api/orders/:id/cancel` | Cancelar pedido (revierte stock y deuda) | `CancelOrderDto` | `Order` |

### Sesiones de Caja (POS)

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `POST` | `/api/cash-sessions/open` | Abrir caja | `OpenCashSessionDto` | `CashSession` |
| `POST` | `/api/cash-sessions/:id/close` | Cerrar caja (con conteo) | `CloseCashSessionDto` | `CashSession & { summary }` |
| `GET` | `/api/cash-sessions/current` | Obtener caja abierta actual | — | `CashSession & { movements }` o `404` |
| `POST` | `/api/cash-sessions/:id/withdrawal` | Retiro de efectivo | `CashWithdrawalDto` | `CashMovement` |
| `POST` | `/api/cash-sessions/:id/deposit` | Depósito de efectivo | `CashDepositDto` | `CashMovement` |
| `GET` | `/api/cash-sessions/:id` | Detalle con todos los movimientos | — | `CashSession & { movements }` |
| `GET` | `/api/cash-sessions` | Historial de sesiones (paginado) | Query: `?page, ?limit, ?from, ?to, ?status` | `{ data: CashSession[], total }` |

### Hojas de Ruta (Distribuidora)

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `POST` | `/api/delivery-routes` | Crear hoja de ruta | `CreateDeliveryRouteDto` | `DeliveryRoute` |
| `GET` | `/api/delivery-routes` | Listar rutas (paginado, filtros) | Query: `?page, ?limit, ?status, ?from, ?to, ?driverName` | `{ data: DeliveryRoute[], total }` |
| `GET` | `/api/delivery-routes/:id` | Detalle con pedidos asignados | — | `DeliveryRoute & { orders }` |
| `PATCH` | `/api/delivery-routes/:id/status` | Cambiar estado de ruta | `UpdateRouteStatusDto` | `DeliveryRoute` |
| `POST` | `/api/delivery-routes/:id/orders` | Asignar pedidos a ruta | `AssignOrdersDto` | `DeliveryRoute & { orders }` |
| `DELETE` | `/api/delivery-routes/:id/orders/:orderId` | Quitar pedido de ruta | — | `204 No Content` |

---

## DTOs

### CreateOrderDto

```typescript
class CreateOrderDto {
  @IsEnum(OrderChannel)
  channel: 'POS' | 'DISTRIBUTOR';

  @IsOptional()
  @IsUUID()
  clientId?: string; // Obligatorio si channel === 'DISTRIBUTOR'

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

  @IsOptional()
  @IsUUID()
  cashSessionId?: string; // Obligatorio si channel === 'POS'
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

### OpenCashSessionDto

```typescript
class OpenCashSessionDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  openingBalance: number; // Efectivo contado al abrir la caja
}
```

### CloseCashSessionDto

```typescript
class CloseCashSessionDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  closingBalance: number; // Efectivo contado al cerrar la caja

  @IsOptional()
  @IsString()
  @MaxLength(1000)
  notes?: string;
}
```

### CashWithdrawalDto

```typescript
class CashWithdrawalDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @IsString()
  @MinLength(3)
  @MaxLength(500)
  description: string; // Ej: "Pago a proveedor", "Gastos menores"
}
```

### CashDepositDto

```typescript
class CashDepositDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;

  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}
```

### CreateDeliveryRouteDto

```typescript
class CreateDeliveryRouteDto {
  @IsDateString()
  date: string;

  @IsString()
  @MinLength(2)
  @MaxLength(100)
  driverName: string;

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

### CashSessionService

```typescript
class CashSessionService {
  openSession(dto: OpenCashSessionDto): Promise<CashSession>;
  closeSession(id: string, dto: CloseCashSessionDto): Promise<CashSession>;
  getCurrentSession(): Promise<CashSession | null>;
  addWithdrawal(sessionId: string, dto: CashWithdrawalDto): Promise<CashMovement>;
  addDeposit(sessionId: string, dto: CashDepositDto): Promise<CashMovement>;
  findById(id: string): Promise<CashSession>;
  findAll(filters: CashSessionFilterParams): Promise<PaginatedResult<CashSession>>;

  /**
   * Registra un movimiento de venta en la caja.
   * Llamado internamente por OrderService al crear una venta POS con pago en efectivo.
   */
  recordSale(
    tx: PrismaTransaction,
    cashSessionId: string,
    amount: Decimal,
    orderId: string,
  ): Promise<CashMovement>;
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
│  ├── Si channel=POS → verificar cashSessionId y sesión abierta   │
│  ├── Si channel=DISTRIBUTOR → verificar clientId existe           │
│  └── Validar que todos los productIds existen y están activos    │
│                                                                  │
│  PASO 2: RESOLUCIÓN DE PRECIOS                                   │
│  ├── Para cada item sin unitPrice:                               │
│  │   1. ClientSpecialPrice (si hay clientId)                     │
│  │   2. ProductPrice del PriceTier del cliente                   │
│  │   3. ProductPrice del PriceTier default                       │
│  └── Calcular subtotales y total                                 │
│                                                                  │
│  PASO 3: CREAR ORDER + ORDER ITEMS                               │
│  ├── tx.order.create(...)                                        │
│  └── tx.orderItem.createMany(...)                                │
│                                                                  │
│  PASO 4: DESCONTAR STOCK                                         │
│  ├── inventoryService.decrementStock(tx, items)                  │
│  ├── → Resuelve packs (ProductComponent)                         │
│  ├── → Aplica optimistic locking                                 │
│  └── → Crea StockMovements                                       │
│                                                                  │
│  PASO 5: PROCESAR PAGOS                                          │
│  ├── tx.payment.createMany(...)                                  │
│  ├── Validar: sum(payments.amount) === order.total               │
│  ├── Si algún payment.method === 'ACCOUNT':                      │
│  │   └── ledgerService.charge(tx, clientId, amount, orderId)     │
│  ├── Si algún payment.method === 'CASH' && channel === 'POS':    │
│  │   └── cashSessionService.recordSale(tx, sessionId, amount)    │
│  └── Si channel === 'POS' sin ACCOUNT → status = 'DELIVERED'    │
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
    if (dto.channel === 'DISTRIBUTOR' && !dto.clientId) {
      throw new OrderRequiresClientException();
    }

    if (dto.channel === 'POS') {
      const session = await tx.cashSession.findFirst({
        where: { id: dto.cashSessionId, status: 'OPEN' },
      });
      if (!session) throw new NoCashSessionException();
    }

    // ── Paso 2: Resolver precios ──
    const resolvedItems = await this.resolveItemPrices(tx, dto);
    const total = resolvedItems.reduce((sum, i) => sum.add(i.subtotal), new Decimal(0));

    // ── Paso 3: Crear Order + Items ──
    const order = await tx.order.create({
      data: {
        channel: dto.channel,
        clientId: dto.clientId ?? null,
        priceTierId: resolvedPriceTierId,
        subtotal: total,
        total: total,
        status: dto.channel === 'POS' ? 'DELIVERED' : 'PENDING',
        notes: dto.notes,
        items: {
          createMany: {
            data: resolvedItems.map(item => ({
              productId: item.productId,
              quantity: item.quantity,
              unitPrice: item.unitPrice,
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

      // Impactar cuenta corriente
      if (payment.method === 'ACCOUNT') {
        if (!dto.clientId) throw new OrderRequiresClientException();
        await this.ledgerService.charge(
          tx, dto.clientId, new Decimal(payment.amount), order.id,
        );
      }

      // Registrar en caja
      if (payment.method === 'CASH' && dto.channel === 'POS' && dto.cashSessionId) {
        await this.cashSessionService.recordSale(
          tx, dto.cashSessionId, new Decimal(payment.amount), order.id,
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
│  4. Revertir movimiento de caja (si fue venta POS en efectivo)   │
│     → Crear CashMovement tipo ADJUSTMENT (negativo)              │
│                                                                  │
│  5. Marcar Order.status = CANCELLED                              │
│  })                                                              │
└──────────────────────────────────────────────────────────────────┘
```

---

## Resolución de Precios — Cascada de Prioridad

```typescript
private async resolveItemPrices(
  tx: PrismaTransaction,
  dto: CreateOrderDto,
): Promise<ResolvedItem[]> {
  // Determinar el PriceTier a usar
  let priceTierId = dto.priceTierId;

  if (!priceTierId && dto.clientId) {
    const client = await tx.client.findUniqueOrThrow({
      where: { id: dto.clientId },
    });
    priceTierId = client.priceTierId;
  }

  if (!priceTierId) {
    const defaultTier = await tx.priceTier.findFirstOrThrow({
      where: { isDefault: true },
    });
    priceTierId = defaultTier.id;
  }

  const resolved: ResolvedItem[] = [];

  for (const item of dto.items) {
    let unitPrice: Decimal;

    if (item.unitPrice !== undefined) {
      // 1. Override manual del vendedor
      unitPrice = new Decimal(item.unitPrice);
    } else if (dto.clientId) {
      // 2. Precio especial del cliente
      const special = await tx.clientSpecialPrice.findUnique({
        where: {
          clientId_productId: { clientId: dto.clientId, productId: item.productId },
        },
      });

      if (special) {
        unitPrice = special.price;
      } else {
        // 3. Precio del tier del cliente
        const tierPrice = await tx.productPrice.findUnique({
          where: {
            productId_priceTierId: { productId: item.productId, priceTierId },
          },
        });

        if (!tierPrice) {
          throw new PriceNotFoundException(item.productId, priceTierId);
        }
        unitPrice = tierPrice.price;
      }
    } else {
      // 4. Precio del tier default (ventas anónimas POS)
      const tierPrice = await tx.productPrice.findUnique({
        where: {
          productId_priceTierId: { productId: item.productId, priceTierId },
        },
      });

      if (!tierPrice) {
        throw new PriceNotFoundException(item.productId, priceTierId);
      }
      unitPrice = tierPrice.price;
    }

    resolved.push({
      productId: item.productId,
      quantity: item.quantity,
      unitPrice,
      subtotal: unitPrice.mul(item.quantity),
    });
  }

  return resolved;
}
```

---

## Sesión de Caja — Detalle

### Cierre de Caja

Al cerrar una sesión, el sistema calcula:

```
expectedBalance = openingBalance
                + sum(CashMovement where type = 'SALE')
                + sum(CashMovement where type = 'DEPOSIT')
                - sum(CashMovement where type = 'WITHDRAWAL')

difference = closingBalance - expectedBalance
```

- `difference > 0` → sobrante de caja
- `difference < 0` → faltante de caja
- `difference === 0` → caja cuadrada

El sistema almacena `expectedBalance` y `closingBalance` pero **no bloquea** el cierre por diferencia. Solo informa.

---

## Reglas de Negocio

### Pedidos

1. **Canal DISTRIBUTOR requiere cliente:** `CreateOrderDto` con `channel=DISTRIBUTOR` y sin `clientId` → `OrderRequiresClientException` (HTTP 400).
2. **Canal POS requiere caja abierta:** `channel=POS` sin `cashSessionId` o sin caja abierta → `NoCashSessionException` (HTTP 400).
3. **Pagos deben cuadrar:** `sum(payments.amount) !== order.total` → `PaymentMismatchException` (HTTP 400). Incluye `expected` y `received`.
4. **Cancelación limitada:** Solo pedidos en `PENDING` o `CONFIRMED` son cancelables → `OrderNotCancellableException` (HTTP 409).
5. **DELIVERED inmutable:** Un pedido `DELIVERED` no se puede cancelar (requiere nota de crédito manual vía `ClientModule`).
6. **Venta POS = DELIVERED:** Las ventas POS se crean directamente en status `DELIVERED` (se cobran y entregan en el acto).
7. **Pago ACCOUNT requiere cliente:** Un payment con `method=ACCOUNT` solo es válido si hay `clientId`.

### Caja

8. **Una caja a la vez:** Solo puede haber una `CashSession` con `status=OPEN` → `CashSessionAlreadyOpenException` (HTTP 409).
9. **POS sin caja = bloqueado:** No se pueden crear ventas POS sin una caja abierta.
10. **Retiro requiere descripción:** `CashWithdrawalDto.description` es obligatorio.
11. **Balance esperado:** Al cerrar, `expectedBalance` se calcula automáticamente. La diferencia con `closingBalance` se informa pero no bloquea.

### Hojas de Ruta

12. **Solo DISTRIBUTOR:** Solo pedidos con `channel=DISTRIBUTOR` pueden asignarse a una ruta.
13. **Solo CONFIRMED:** Solo pedidos con `status=CONFIRMED` pueden asignarse.
14. **Ruta terminada es inmutable:** Una ruta en `COMPLETED` o `CANCELLED` no admite cambios → `RouteNotModifiableException` (HTTP 409).
15. **Un pedido, una ruta:** Un pedido solo puede estar en una ruta a la vez.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Cuándo se lanza |
|-----------|------------|-----------------|
| `OrderRequiresClientException` | 400 | Pedido DISTRIBUTOR sin clientId, o pago ACCOUNT sin cliente |
| `NoCashSessionException` | 400 | Venta POS sin caja abierta |
| `PaymentMismatchException` | 400 | Suma de pagos ≠ total del pedido |
| `OrderNotCancellableException` | 409 | Cancelar un pedido DELIVERED o CANCELLED |
| `OrderNotFoundException` | 404 | Pedido no encontrado |
| `PriceNotFoundException` | 404 | Producto sin precio en el tier requerido |
| `CashSessionAlreadyOpenException` | 409 | Intentar abrir caja con otra ya abierta |
| `CashSessionNotFoundException` | 404 | Sesión de caja no encontrada |
| `RouteNotModifiableException` | 409 | Modificar ruta COMPLETED o CANCELLED |
| `OrderAlreadyInRouteException` | 409 | Pedido ya asignado a otra ruta |

---

## Swagger/OpenAPI

- `@ApiTags('Ventas')` en `OrderController`
- `@ApiTags('Caja')` en `CashSessionController`
- `@ApiTags('Hojas de Ruta')` en `DeliveryRouteController`
- Documentar el flujo transaccional en la descripción de `POST /api/orders`
- Incluir los posibles errores 400/409 en cada endpoint con `@ApiResponse()`
