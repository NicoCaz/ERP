# Feature Spec: InventoryModule

## Propósito

El guardián del stock. Es el **único módulo** que interactúa con la tabla `Inventory`. Implementa **Optimistic Locking** con el campo `version` para garantizar que no se venda mercadería que no existe bajo concurrencia. Toda mutación de stock genera un `StockMovement` como audit trail.

## Modelos que Posee

- `Inventory`
- `StockMovement`

## Dependencias

- **Importa:** Ningún módulo de dominio. Solo `@sede/database`.
- **Exporta:** `InventoryService` (consumido por `SalesModule`).

---

## API Endpoints

### Stock

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/inventory` | Listar stock actual (paginado) | Query: `?page, ?limit, ?search, ?lowStock, ?categoryId` | `{ data: InventoryItem[], total }` |
| `GET` | `/api/inventory/products/:productId` | Stock de un producto específico | — | `Inventory & { product }` |
| `POST` | `/api/inventory/adjust` | Ajuste manual de stock | `AdjustStockDto` | `StockMovement` |
| `POST` | `/api/inventory/purchase` | Ingreso por compra (bulk) | `PurchaseStockDto` | `StockMovement[]` |
| `POST` | `/api/inventory/production` | Ingreso por producción (hielo) | `ProductionStockDto` | `StockMovement[]` |
| `PATCH` | `/api/inventory/products/:productId/cost` | Corregir avgCost manualmente | `SetAvgCostDto` | `Inventory` |

### Compras (Historial)

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/inventory/purchases` | Historial de compras (paginado) | Query: `?page, ?limit, ?productId, ?from, ?to` | `{ data: (StockMovement & { product })[], total }` |
| `PATCH` | `/api/inventory/purchases/:movementId` | Corregir el `unitCost` de una compra mal cargada | `CorrectPurchaseCostDto` | `StockMovement` |

> El historial de compras **es** la lista de `StockMovement` con `type=PURCHASE` — no hay tabla aparte. El endpoint dedicado existe para que el frontend muestre "qué compré, cuándo y a cuánto" sin filtrar a mano.

### Movimientos (Audit Trail)

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/inventory/movements` | Historial general (paginado) | Query: `?page, ?limit, ?type, ?from, ?to, ?productId` | `{ data: StockMovement[], total }` |

> Historial de un producto: `GET /api/inventory/movements?productId=...` (mismo listado con filtro). Evita colisión Nest entre rutas estáticas y `:productId`.

### Alertas

| Método | Ruta | Descripción | Response |
|--------|------|-------------|----------|
| `GET` | `/api/inventory/low-stock` | Productos con stock bajo (< umbral configurable) | `InventoryItem[]` |

---

## DTOs

### AdjustStockDto

```typescript
class AdjustStockDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @NotEquals(0)
  quantity: number; // Positivo = entrada, negativo = salida

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reference: string; // Motivo del ajuste (obligatorio)
}
```

### PurchaseStockDto

```typescript
class PurchaseStockDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PurchaseItemDto)
  @ArrayMinSize(1)
  items: PurchaseItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reference?: string; // Nro de remito, proveedor, etc.
}

class PurchaseItemDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost: number; // Precio unitario pagado al proveedor. Obligatorio.
}
```

> Caso de uso: "compré 100 unidades de X a $Y" → `POST /api/inventory/purchase` con `{ items: [{ productId, quantity: 100, unitCost: Y }] }`.

### SetAvgCostDto

```typescript
class SetAvgCostDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  avgCost: number; // Nuevo costo promedio del producto

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string; // Justificación obligatoria (queda en el audit trail)
}
```

### CorrectPurchaseCostDto

```typescript
class CorrectPurchaseCostDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost: number; // Costo correcto de esa compra

  @IsString()
  @MinLength(5)
  @MaxLength(500)
  reason: string;
}
```

### ProductionStockDto

```typescript
class ProductionStockDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ProductionItemDto)
  @ArrayMinSize(1)
  items: ProductionItemDto[];

  @IsOptional()
  @IsString()
  @MaxLength(500)
  reference?: string; // Lote, turno, etc.
}

class ProductionItemDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(1)
  quantity: number;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  unitCost?: number; // Costo de producir la unidad (ej. hielo ≈ $200/bolsa). Si viene, recalcula WAC. El front lo pregunta y sugiere el último costo conocido.
}
```

---

## Servicios

### InventoryService (EXPORTADO)

> Todos los métodos de mutación aceptan un `tx: PrismaTransaction` como primer parámetro para participar en transacciones distribuidas orquestadas por `SalesModule`.

```typescript
class InventoryService {
  /**
   * Descuenta stock atómicamente con optimistic locking.
   * Crea un StockMovement tipo SALE por cada producto.
   *
   * @throws InsufficientStockException si no hay stock suficiente
   * @throws StockConflictException si hay conflicto de versión (concurrencia)
   * @throws ProductNotInInventoryException si el producto no tiene registro en Inventory
   */
  decrementStock(
    tx: PrismaTransaction,
    items: Array<{ productId: string; quantity: number }>,
    reference?: string,
  ): Promise<void>;

  /**
   * Incrementa stock (compra, devolución, producción).
   * Crea o actualiza el registro de Inventory.
   * Crea un StockMovement con el tipo correspondiente.
   */
  incrementStock(
    tx: PrismaTransaction,
    items: Array<{ productId: string; quantity: number; unitCost?: number }>,
    type: MovementType,
    reference?: string,
  ): Promise<void>;

  /**
   * Costo promedio actual de un producto (Inventory.avgCost).
   * Usado por SalesModule para congelar unitCost en OrderItem.
   */
  getAvgCost(tx: PrismaTransaction, productId: string): Promise<Decimal>;

  /**
   * Corrección manual del costo promedio.
   * Setea Inventory.avgCost al valor dado y registra un StockMovement
   * tipo COST_CORRECTION (quantity=0, unitCost=nuevo valor, reference=reason).
   * No toca la cantidad de stock.
   * Corre en su propia transacción con optimistic locking: lee `version`,
   * UPDATE ... WHERE version = expected, `StockConflictException` si count = 0.
   */
  setAvgCost(productId: string, dto: SetAvgCostDto): Promise<Inventory>;

  /**
   * Historial de compras: StockMovements con type=PURCHASE, con producto incluido.
   */
  findPurchases(filters: PurchaseFilterParams): Promise<PaginatedResult<StockMovement>>;

  /**
   * Corrige el unitCost de una compra ya registrada (error de tipeo).
   * Corre en su propia transacción con optimistic locking sobre Inventory
   * (lee `version`, UPDATE ... WHERE version = expected, `StockConflictException` si count = 0).
   * - Actualiza el unitCost del StockMovement original.
   * - Recalcula el avgCost aplicando el delta de costo, acotado a las unidades
   *   que siguen en stock (evita saltos cuando qtyCompra > stockActual):
   *     avgCost += (nuevoCost - viejoCost) × min(qtyCompra, stockActual) / stockActual
   *   (si stockActual <= 0, avgCost = nuevoCost).
   *   El cambio nunca supera |nuevoCost - viejoCost| por unidad.
   * - Registra un StockMovement COST_CORRECTION con el reason.
   * NO recalcula los unitCost ya congelados en ventas pasadas — los márgenes
   * históricos entre la compra errónea y la corrección quedan como estaban.
   *
   * @throws NotAPurchaseException si el movimiento no es type=PURCHASE
   */
  correctPurchaseCost(movementId: string, dto: CorrectPurchaseCostDto): Promise<StockMovement>;

  /**
   * Consulta stock disponible de un producto (Inventory.quantity).
   */
  getStock(productId: string): Promise<number>;

  /**
   * Listar inventario con filtros y paginación.
   */
  findAll(filters: InventoryFilterParams): Promise<PaginatedResult<InventoryItem>>;

  /**
   * Ajuste manual de stock. Puede ser positivo o negativo.
   * Crea un StockMovement tipo ADJUSTMENT.
   */
  adjustStock(dto: AdjustStockDto): Promise<StockMovement>;

  /**
   * Ingreso de stock por compra. Procesa múltiples ítems.
   */
  purchaseStock(dto: PurchaseStockDto): Promise<StockMovement[]>;

  /**
   * Ingreso de stock por producción (hielo). Similar a purchase.
   */
  productionStock(dto: ProductionStockDto): Promise<StockMovement[]>;
}
```

---

## Optimistic Locking — Implementación Obligatoria

Este es el patrón más crítico del módulo. Garantiza consistencia de stock bajo concurrencia.

### Flujo de `decrementStock`

```typescript
async decrementStock(tx, items, reference) {
  for (const item of items) {
    // 1. Leer el inventory actual
    const inv = await tx.inventory.findUnique({
      where: { productId: item.productId },
    });

    if (!inv) {
      throw new ProductNotInInventoryException(item.productId);
    }

    // 2. Verificar stock suficiente
    if (inv.quantity < item.quantity) {
      throw new InsufficientStockException(
        item.productId,
        inv.quantity,     // disponible
        item.quantity,    // solicitado
      );
    }

    // 3. Update con WHERE version = expected (OPTIMISTIC LOCK)
    const updated = await tx.inventory.updateMany({
      where: {
        productId: item.productId,
        version: inv.version,  // ← CLAVE
      },
      data: {
        quantity: { decrement: item.quantity },
        version: { increment: 1 },
      },
    });

    // 4. Si no matcheó ninguna fila → conflicto de concurrencia
    if (updated.count === 0) {
      throw new StockConflictException(item.productId);
    }

    // 5. Registrar movimiento de auditoría (con snapshot del costo)
    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        type: 'SALE',
        quantity: -item.quantity,
        unitCost: inv.avgCost,
        reference,
      },
    });
  }
}
```

### Flujo de `incrementStock` (con costo promedio ponderado)

En cada **PURCHASE** se recalcula `avgCost` con promedio ponderado (WAC):

```
nuevoAvgCost = (stockActual × avgCostActual + cantidadComprada × unitCost)
             / (stockActual + cantidadComprada)
```

- Si `stockActual <= 0` (sin stock o negativo por ajustes) → `avgCost = unitCost` de la compra.
- RETURN / PRODUCTION / ADJUSTMENT positivo sin `unitCost` → no tocan `avgCost`.
- PRODUCTION con `unitCost` (costo de producir hielo, si se conoce) → mismo cálculo WAC.

```typescript
async incrementStock(tx, items, type, reference) {
  for (const item of items) {
    const inv = await tx.inventory.findUnique({
      where: { productId: item.productId },
    });

    // WAC: solo cuando la entrada trae costo (PURCHASE, opcionalmente PRODUCTION)
    let avgCost = inv?.avgCost ?? new Decimal(0);
    if (item.unitCost !== undefined) {
      const cost = new Decimal(item.unitCost);
      const currentQty = inv?.quantity ?? 0;
      avgCost = currentQty <= 0
        ? cost
        : avgCost.mul(currentQty).add(cost.mul(item.quantity))
                 .div(currentQty + item.quantity)
                 .toDecimalPlaces(2);
    }

    if (!inv) {
      // Primera vez: create. Unique en productId cubre carrera de dos creates.
      await tx.inventory.create({
        data: {
          productId: item.productId,
          quantity: item.quantity,
          avgCost,
          version: 0,
        },
      });
    } else {
      // OPTIMISTIC LOCK: mismo patrón que decrementStock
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
        quantity: item.quantity, // Siempre positivo para entradas
        unitCost: item.unitCost ?? null,
        reference,
      },
    });
  }
}
```

> **¿Por qué WAC y no FIFO?** FIFO requiere trackear lotes (tabla extra, lógica de consumo por lote). Para bebidas —producto homogéneo, alta rotación, inflación pareja— el promedio ponderado da márgenes correctos con un solo campo. Si algún día se necesita costo por lote (vencimientos), se migra.

---

## Reglas de Negocio

1. **Stock insuficiente:** No se puede vender si el stock es menor al solicitado → `InsufficientStockException` (HTTP 409). La excepción incluye `productId`, `available`, `requested`.
2. **Conflicto de versión:** Si el optimistic lock falla (otro proceso modificó el stock entre lectura y escritura) → `StockConflictException` (HTTP 409). El cliente debe reintentar.
3. **Audit trail obligatorio:** Toda mutación de stock genera un `StockMovement`. Sin excepciones.
4. **Stock no negativo en ventas:** `decrementStock` impide que una venta baje el stock de 0. Los ajustes manuales (`adjustStock`) SÍ pueden dejar stock negativo a propósito (corrección de inventario); el WAC contempla `stockActual <= 0`.
5. **Solo unidades:** Cada producto tiene su propia fila en `Inventory`. No hay packs ni stock derivado.
6. **Ajuste requiere referencia:** Todo ajuste manual requiere una justificación en el campo `reference`.
7. **Ingreso crea inventory:** Si un producto no tiene registro en `Inventory`, el `incrementStock` lo crea.
8. **Compra requiere costo:** `PurchaseItemDto.unitCost` es obligatorio. Cada compra recalcula `Inventory.avgCost` con promedio ponderado.
9. **avgCost corregible:** El usuario puede pisar `avgCost` manualmente (`PATCH /inventory/products/:productId/cost`) con justificación obligatoria. Queda `StockMovement` tipo `COST_CORRECTION` como auditoría. Caso típico: el stock del sistema estaba inflado (decía 10, había 0) y el WAC de la última compra quedó contaminado por el promedio con unidades fantasma.
10. **Compra corregible:** El `unitCost` de una compra pasada se puede corregir (`PATCH /inventory/purchases/:movementId`). Ajusta el `avgCost` actual proporcionalmente y deja auditoría. Los costos ya congelados en ventas (`OrderItem.unitCost`) NO se reescriben.
11. **Corregir stock + costo juntos:** Para el escenario "stock dice 10, hay 0": primero ajustar stock a la realidad (`POST /inventory/adjust` con -10), después comprar — con stock en 0 el WAC toma directamente el costo nuevo y no hace falta corrección manual.
12. **Costo de producción (hielo):** El ingreso por producción registra `unitCost` por unidad (hoy ≈ $200/bolsa de hielo, editable en cada batch). El front **debe pedir el costo antes de confirmar** la producción y sugerir el último conocido. Sin `unitCost`, el WAC no se actualiza y la venta mostraría margen inflado (COGS 0). Si el costo cambia, se ingresa el nuevo valor en el próximo batch o se corrige con `PATCH /inventory/products/:productId/cost`.
13. **Corrección de costos con lock:** `setAvgCost` y `correctPurchaseCost` mutan `Inventory`, así que usan optimistic locking (leen `version`, `UPDATE ... WHERE version = expected`, `StockConflictException` si count = 0), igual que `decrementStock` / `incrementStock`. Ninguna mutación de `Inventory` escapa al lock.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Payload | Cuándo se lanza |
|-----------|------------|---------|-----------------|
| `InsufficientStockException` | 409 | `{ productId, productName, available, requested }` | Stock < cantidad solicitada |
| `StockConflictException` | 409 | `{ productId, message: "Conflicto de concurrencia, reintente" }` | Optimistic lock fail |
| `ProductNotInInventoryException` | 404 | `{ productId }` | Producto sin registro en Inventory |
| `NotAPurchaseException` | 400 | `{ movementId, type }` | Corregir costo de un movimiento que no es PURCHASE |

---

## Swagger/OpenAPI

- `@ApiTags('Inventario')` en `InventoryController`
- Los endpoints de mutación (`/adjust`, `/purchase`, `/production`) deben documentar los posibles errores 409
- Incluir ejemplos de request/response para bulk operations
