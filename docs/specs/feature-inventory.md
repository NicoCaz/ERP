# Feature Spec: InventoryModule

## Propósito

El guardián del stock. Es el **único módulo** que interactúa con la tabla `Inventory`. Implementa **Optimistic Locking** con el campo `version` para garantizar que no se venda mercadería que no existe bajo concurrencia. Toda mutación de stock genera un `StockMovement` como audit trail.

## Modelos que Posee

- `Inventory`
- `StockMovement`

## Dependencias

- **Importa:** `CatalogModule` (para resolver `ProductComponent` al descomponer packs).
- **Exporta:** `InventoryService` (consumido por `SalesModule`).

---

## API Endpoints

### Stock

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/inventory` | Listar stock actual (paginado) | Query: `?page, ?limit, ?search, ?lowStock, ?categoryId` | `{ data: InventoryItem[], total }` |
| `GET` | `/api/inventory/:productId` | Stock de un producto específico | — | `Inventory & { product }` |
| `POST` | `/api/inventory/adjust` | Ajuste manual de stock | `AdjustStockDto` | `StockMovement` |
| `POST` | `/api/inventory/purchase` | Ingreso por compra (bulk) | `PurchaseStockDto` | `StockMovement[]` |
| `POST` | `/api/inventory/production` | Ingreso por producción (hielo) | `ProductionStockDto` | `StockMovement[]` |

### Movimientos (Audit Trail)

| Método | Ruta | Descripción | DTO Request | Response |
|--------|------|-------------|-------------|----------|
| `GET` | `/api/inventory/movements` | Historial general (paginado) | Query: `?page, ?limit, ?type, ?from, ?to, ?productId` | `{ data: StockMovement[], total }` |
| `GET` | `/api/inventory/movements/:productId` | Historial de un producto | Query: `?page, ?limit, ?type` | `{ data: StockMovement[], total }` |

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
   * Si el producto es compuesto (pack), descompone en componentes.
   * Crea un StockMovement tipo SALE por cada producto afectado.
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
    items: Array<{ productId: string; quantity: number }>,
    type: MovementType,
    reference?: string,
  ): Promise<void>;

  /**
   * Consulta stock disponible de un producto.
   * Si es compuesto, devuelve el stock calculado basado en componentes
   * (mínimo de stock_componente / cantidad_por_pack).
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
  // 1. Resolver packs → expandir a componentes individuales
  const expandedItems = await this.expandCompositeProducts(tx, items);

  for (const item of expandedItems) {
    // 2. Leer el inventory actual
    const inv = await tx.inventory.findUnique({
      where: { productId: item.productId },
    });

    if (!inv) {
      throw new ProductNotInInventoryException(item.productId);
    }

    // 3. Verificar stock suficiente
    if (inv.quantity < item.quantity) {
      throw new InsufficientStockException(
        item.productId,
        inv.quantity,     // disponible
        item.quantity,    // solicitado
      );
    }

    // 4. Update con WHERE version = expected (OPTIMISTIC LOCK)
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

    // 5. Si no matcheó ninguna fila → conflicto de concurrencia
    if (updated.count === 0) {
      throw new StockConflictException(item.productId);
    }

    // 6. Registrar movimiento de auditoría
    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        type: 'SALE',
        quantity: -item.quantity,
        reference,
      },
    });
  }
}
```

### Flujo de `incrementStock`

```typescript
async incrementStock(tx, items, type, reference) {
  for (const item of items) {
    // Upsert: crea el registro si no existe, incrementa si ya existe
    await tx.inventory.upsert({
      where: { productId: item.productId },
      create: {
        productId: item.productId,
        quantity: item.quantity,
        version: 0,
      },
      update: {
        quantity: { increment: item.quantity },
        version: { increment: 1 },
      },
    });

    await tx.stockMovement.create({
      data: {
        productId: item.productId,
        type,
        quantity: item.quantity, // Siempre positivo para entradas
        reference,
      },
    });
  }
}
```

---

## Descomposición de Packs (Productos Compuestos)

Cuando se vende un producto con `isComposite=true`, el `InventoryService` debe:

1. Consultar los `ProductComponent` del pack vía `CatalogService`.
2. **Descontar stock de cada componente individual**, no del pack.
3. Multiplicar: `cantidad_pedida × cantidad_por_componente`.

### Ejemplo

Producto: "Pack Coca-Cola x6" (`isComposite=true`)
Componentes: `[{ childProduct: "Coca-Cola 500ml", quantity: 6 }]`

Pedido: 2 packs → Se descuentan 12 unidades de "Coca-Cola 500ml".

```typescript
private async expandCompositeProducts(
  tx: PrismaTransaction,
  items: Array<{ productId: string; quantity: number }>,
): Promise<Array<{ productId: string; quantity: number }>> {
  const expanded: Array<{ productId: string; quantity: number }> = [];

  for (const item of items) {
    const product = await tx.product.findUniqueOrThrow({
      where: { id: item.productId },
      include: { components: true },
    });

    if (product.isComposite && product.components.length > 0) {
      // Expandir pack a componentes
      for (const comp of product.components) {
        expanded.push({
          productId: comp.childProductId,
          quantity: item.quantity * comp.quantity,
        });
      }
    } else {
      // Producto simple, se descuenta directo
      expanded.push(item);
    }
  }

  // Consolidar ítems duplicados (si un componente aparece en varios packs)
  return this.consolidateItems(expanded);
}
```

---

## Stock de Productos Compuestos (Lectura)

Cuando se consulta el stock de un producto compuesto, el stock "disponible" se calcula como:

```
stock_pack = min(stock_componente_i / cantidad_componente_i) para todo i
```

Ejemplo:
- Pack Coca x6: componentes = [{ Coca 500ml, qty: 6 }]
- Stock Coca 500ml = 30
- Stock disponible del pack = floor(30 / 6) = **5 packs**

---

## Reglas de Negocio

1. **Stock insuficiente:** No se puede vender si el stock es menor al solicitado → `InsufficientStockException` (HTTP 409). La excepción incluye `productId`, `available`, `requested`.
2. **Conflicto de versión:** Si el optimistic lock falla (otro proceso modificó el stock entre lectura y escritura) → `StockConflictException` (HTTP 409). El cliente debe reintentar.
3. **Audit trail obligatorio:** Toda mutación de stock genera un `StockMovement`. Sin excepciones.
4. **Stock nunca negativo:** La validación en `decrementStock` previene que el stock baje de 0.
5. **Productos compuestos sin stock propio:** Los packs no tienen fila en `Inventory`. Su stock se calcula a partir de los componentes.
6. **Ajuste requiere referencia:** Todo ajuste manual requiere una justificación en el campo `reference`.
7. **Ingreso crea inventory:** Si un producto no tiene registro en `Inventory`, el `incrementStock` lo crea con `upsert`.

---

## Excepciones Personalizadas

| Excepción | Código HTTP | Payload | Cuándo se lanza |
|-----------|------------|---------|-----------------|
| `InsufficientStockException` | 409 | `{ productId, productName, available, requested }` | Stock < cantidad solicitada |
| `StockConflictException` | 409 | `{ productId, message: "Conflicto de concurrencia, reintente" }` | Optimistic lock fail |
| `ProductNotInInventoryException` | 404 | `{ productId }` | Producto sin registro en Inventory |

---

## Swagger/OpenAPI

- `@ApiTags('Inventario')` en `InventoryController`
- Los endpoints de mutación (`/adjust`, `/purchase`, `/production`) deben documentar los posibles errores 409
- Incluir ejemplos de request/response para bulk operations
