# Feature Spec: Inventario

## Propósito

El guardián del stock. Es el **único módulo** que interactúa con la tabla `Inventory`. Implementa **Optimistic Locking** con el campo `version` para garantizar que no se venda mercadería que no existe bajo concurrencia. Toda mutación de stock genera un `StockMovement` como audit trail.

## Implementación

| Qué | Dónde |
|---|---|
| Servicio | `src/lib/server/inventory.ts` (`inventoryService`) |
| Pantallas | `src/routes/(app)/inventario/` (stock, ajuste, compras, movimientos, valorizado) |

## Modelos que Posee

- `Inventory`
- `StockMovement`

## Dependencias

- **Importa:** `BusinessError` de `catalog.ts`, y `db`.
- **Lo consumen:** `orders.ts` y `pos.ts`, pasándole su `tx`.
- Es el **único** módulo que escribe la tabla `Inventory`.

## Acceso

Todo por `load` + form actions del backoffice. **No hay endpoints REST de inventario.**

| Pantalla | Ruta | Qué hace |
|---|---|---|
| Stock actual | `/inventario` | Producto, stock, WAC, estado, total valorizado |
| Contar stock | `/inventario/conteo` | Conteo rápido: una cantidad por producto, lo más vendido primero |
| Ajuste manual | `/inventario/ajuste` | Roturas, vencidos y faltantes, o corregir solo el costo (`setAvgCost`) |
| Compras | `/inventario/compras` | Una fila por compra (proveedor, total, detalle, factura). Repetir compra |
| Cargar compra | `/inventario/compras/nuevo` | Ingreso de mercadería: a mano, con foto o desde Reposición |
| Movimientos | `/inventario/movimientos` | Audit trail completo |
| Valorizado | `/inventario/valorizado` | Stock × costo y stock × precio |

### Sin cargar ≠ sin stock

Un producto sin fila en `Inventory` nunca tuvo stock cargado: su stock es desconocido, no cero.
Stock Actual, Reposición y el Dashboard lo muestran como "Sin cargar" y no lo cuentan como crítico.
`/inventario?estado=` filtra por `sin-cargar`, `sin-stock` o `bajo`.

### Conteo rápido

- "Falta contar" lista lo nunca cargado y lo que se siguió vendiendo después de llegar a cero,
  ordenado por cantidad de ventas en 30 días (`src/lib/stock-count.ts`).
- Guardar fija el stock en lo contado (movimiento `ADJUSTMENT`, referencia "Conteo de stock").
  Contar 0, o lo mismo que decía el sistema, también queda registrado.
- Un campo vacío nunca se toma como 0.

### Cargar compra

- Se carga como dice la factura: cuántos, unidades por pack y precio de cada pack. `toUnits`
  (`src/lib/purchase.ts`) lo pasa a unidades y costo unitario, que es lo que se guarda.
- Avisa por renglón (`purchaseAlert`): costo mayor o igual a un precio de venta (pide confirmar),
  suba desde la última compra, o costo sospechosamente bajo.
- Avisa si en los últimos 3 días ya hay una compra con los mismos productos y cantidades.
- La foto de la factura (`/api/inventory/scan-receipt`) completa este mismo formulario. Un producto
  solo se vincula si coincide el tamaño (`matchProduct`); si hay duda, lo elige la persona.
- "Repartir la diferencia" ajusta los precios al total de la factura (IVA, descuentos).
- Una compra no tiene tabla propia: sus renglones `PURCHASE` comparten `createdAt`.
- Reposición y "Repetir compra" abren el formulario ya completado, vía el borrador en `localStorage`.

### Sugerencias de reposición

En `/inventario/reposicion` se muestran los productos activos con stock
gestionado y sus unidades vendidas en los últimos 30 días. Las ventas
confirmadas y entregadas cuentan para la demanda. La cobertura divide el stock
por la venta diaria promedio. Se sugiere reponer hasta cubrir otros 30 días al
ritmo observado y se puede descargar el pedido sugerido para compartirlo.

### Sin pantalla

| Método | Estado |
|---|---|
| `productionStock` | **Sin UI.** La producción de hielo se carga hoy como una compra normal, así que el tipo de movimiento `PRODUCTION` no se genera desde ninguna pantalla |
| `correctPurchaseCost` | **Sin UI.** Corregir el costo de una compra ya cargada (y su `COST_CORRECTION`) solo se puede por código |

## Entradas

Objetos planos; las validaciones son chequeos explícitos en el servicio.

```ts
adjustStock({ productId, quantity /* delta, +/- */, reference /* obligatorio */ }, userId?)
purchaseStock({ items: [{ productId, quantity, unitCost }], reference? }, userId?)
productionStock({ items: [{ productId, quantity, unitCost? }], reference? }, userId?)
setAvgCost(productId, { avgCost, reason }, userId?)
correctPurchaseCost(movementId, { unitCost, reason }, userId?)
```

`quantity` es **entero** en toda la cadena: no hay venta por peso.

## inventoryService

Los dos primeros reciben `tx` porque corren dentro de la transacción de una venta:

```ts
decrementStock(tx, items, reference?, userId?)   // venta: valida stock + locking
incrementStock(tx, items, type, reference?, userId?) // compra/producción/devolución: recalcula WAC
getSaleCost(tx, productId)                        // costo a guardar en la venta: real, o estimado
```

El resto abre su propia transacción:

```ts
getStock(productId)
getByProductId(productId)
findAll(filters)          // { search, categoryId, lowStock, page, limit }
findMovements(filters)    // { productId, type, from, to, page, limit }
findPurchases(filters)
getValuedInventory(filters)
adjustStock(data, userId?)
purchaseStock(data, userId?)
productionStock(data, userId?)
setAvgCost(productId, data, userId?)
correctPurchaseCost(movementId, data, userId?)
```

## Optimistic Locking

Toda mutación de `Inventory` sigue el mismo patrón: leer `version`, calcular, y
escribir con `WHERE version = <la leída>`. Si el UPDATE no afecta filas, otro
proceso ganó la carrera → `StockConflictError` (409).

```ts
const inv = await tx.query.inventory.findFirst({
  where: eq(schema.inventory.productId, item.productId),
});
if (!inv) throw ProductNotInInventoryError(item.productId);
if (inv.quantity < item.quantity)
  throw InsufficientStockError(item.productId, inv.quantity, item.quantity);

const updated = await tx.update(schema.inventory)
  .set({ quantity: inv.quantity - item.quantity, version: inv.version + 1, updatedAt: new Date() })
  .where(and(
    eq(schema.inventory.productId, item.productId),
    eq(schema.inventory.version, inv.version),   // ← el lock
  ))
  .returning();
if (updated.length === 0) throw StockConflictError(item.productId);
```

Sin el `WHERE version`, dos ventas simultáneas del mismo producto leen el mismo
stock y la segunda pisa a la primera: se vende mercadería que no existe.

Todo movimiento deja un `StockMovement`. En las salidas la `quantity` se guarda
**negativa** (`-item.quantity`) y el `unitCost` es el `avgCost` del momento.

### WAC — costo promedio ponderado

`incrementStock` lo recalcula solo si el item trae `unitCost`:

```
WAC = (stockActual × avgCostActual + cantidadIngresada × unitCost)
      ────────────────────────────────────────────────────────────
                  stockActual + cantidadIngresada
```

Redondeado a 2 decimales. Con `stockActual <= 0` el WAC pasa a ser directamente
el `unitCost` del ingreso: promediar contra un stock en cero o negativo daría
cualquier cosa.

Si hay stock contado pero sin costo (`avgCost = 0`), el promedio usa el costo
estimado de ese stock, nunca $0.

Si el producto no tenía fila en `Inventory`, se crea con `version = 0`.

### Costo estimado

`avgCost = 0` significa "costo desconocido". Mientras no haya una compra, el costo
se estima desde el precio de venta (`lib/estimated-cost.ts` y su gemelo SQL
`lib/server/estimated-cost.ts`):

- Con precio Mayorista: `mayorista / 1,11`.
- Sin Mayorista: `precio de la lista por defecto / 1,60`.
- Sin precio, o producto que no maneja stock: sigue sin costo.

La estimación se calcula al leer y se muestra como "estimado"; nunca se escribe en
`Inventory.avgCost`. En los reportes, una línea es estimada si se guardó con costo 0
o si se vendió antes de la primera compra o corrección de costo del producto.

## Reglas de Negocio

1. **Única puerta al stock.** Solo `inventoryService` escribe `Inventory`. Nadie más, ni siquiera con `tx`.
2. **Optimistic locking obligatorio** en toda mutación. Conflicto → `StockConflictError` (409).
3. **No se vende lo que no hay.** `decrementStock` valida antes → `InsufficientStockError` (409). No existe stock negativo por venta.
4. **Producto sin fila en `Inventory`** no se puede vender → `ProductNotInInventoryError`. `incrementStock` sí la crea.
5. **Audit trail completo.** Toda mutación deja un `StockMovement`, con `userId` cuando se sabe quién fue.
6. **Salidas en negativo.** `StockMovement.quantity` es negativa en `SALE`. Sumar la columna da la variación neta.
7. **El WAC solo se mueve con costo.** Un ingreso sin `unitCost` suma unidades y deja el `avgCost` como estaba.
8. **`unitCost` congelado en la venta.** `OrderItem.unitCost` guarda el `avgCost` del momento (o el estimado, si no hay costo real). Solo las ventas viejas guardadas en 0 se estiman con el precio de hoy. Para el resto: el margen histórico no se recalcula con el costo de hoy.
9. **El ajuste manual exige motivo.** `reference` es obligatorio: es para roturas, vencimientos y diferencias de conteo, nunca para ventas ni compras.
10. **Sin lotes ni FIFO.** Se descartó por complejidad; el WAC alcanza para el margen.
11. **Cantidades enteras.** Sin venta por peso.
12. **Productos con `isStockManaged=false`** (hoy solo `MONTO-AJUSTE`) no pasan por acá.

## Errores

| Error | HTTP | Cuándo |
|-----------|------------|-----------------|
| `InsufficientStockError` | 409 | Stock disponible menor al pedido |
| `StockConflictError` | 409 | Otra transacción cambió la fila (choque de `version`) |
| `ProductNotInInventoryError` | 404 | El producto no tiene fila en `Inventory` |
| `NotAPurchaseError` | 400 | `correctPurchaseCost` sobre un movimiento que no es `PURCHASE` |
