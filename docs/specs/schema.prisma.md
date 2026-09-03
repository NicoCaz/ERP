# Spec: Modelo de Datos

## Dónde está la verdad

| Archivo | Rol |
|---|---|
| `packages/database/prisma/schema.prisma` | **Fuente de verdad.** Define lo que existe en la base |
| `packages/database/prisma/migrations/**` | Cómo se llegó ahí. Es lo único que se aplica |
| `apps/erp-frontend/src/lib/server/db/schema.ts` | Espejo en Drizzle, para tipar las queries. **No crea nada** |

> Este documento **no** repite el schema campo por campo: esa copia ya se pudrió
> una vez (le faltaban `CashSession`, `Invoice`, `Offer`, `Settings` y sus enums).
> Para el detalle, leer `schema.prisma`. Acá están las convenciones, el mapa de
> modelos y las trampas — lo que el archivo no dice.

---

## Convenciones

| Regla | Detalle |
|---|---|
| Tablas | `PascalCase` **singular**: `Product`, `Order`, `CashSession` |
| Columnas | `camelCase`: `unitPrice`, `createdAt`, `isActive` |
| IDs | UUID v4 `@default(dbgenerated("gen_random_uuid()")) @db.Uuid` |
| Números de negocio | `serial` aparte del id: `Order.orderNumber`, `AccountTransaction.seq` |
| Dinero | `Decimal @db.Decimal(12, 2)` — `numeric(12,2)` en Drizzle. **Nunca float** |
| Timestamps | `createdAt @default(now())` y `updatedAt @updatedAt` en toda tabla transaccional |
| Soft delete | `isActive` en catálogo; `status = 'CANCELLED'` en pedidos, gastos y movimientos |
| Relaciones | Siempre explícitas (`@relation`), y espejadas en las `relations()` de Drizzle |

Las tablas en `PascalCase` vienen de Prisma y hay que respetarlas: el espejo de
Drizzle las nombra literal (`pgTable("Order", ...)`).

---

## Mapa de modelos

### Catálogo
| Modelo | Para qué | Notas |
|---|---|---|
| `Category` | Agrupa productos | `parentId` auto-referencial: soporta árbol, se usa plano |
| `Product` | Unidad de stock | `sku` y `barcode` **nullable y únicos** — las líneas agrupadoras no tienen EAN. `isStockManaged=false` para `MONTO-AJUSTE` |
| `PriceTier` | Lista de precios | `isDefault=true` = la que usa el POS (`Local`) |
| `ProductPrice` | Precio de un producto en una lista | Un producto sin fila acá no se puede vender en esa lista |
| `Offer` / `OfferItem` | Precio total fijo si el carrito cumple las cantidades | `OfferType`: `QTY_BREAK` \| `COMBO`. `quantity` es **entero** |

### Clientes
| Modelo | Para qué | Notas |
|---|---|---|
| `Client` | Cliente B2B | `cuit` único. El cliente **Consumidor Final** del seed usa `00000000000` y lo necesita el POS |
| `AccountTransaction` | Ledger de cuenta corriente | `balance` es el saldo **corrido** tras el asiento, para leerlo en O(1). Es el único campo que puede ser negativo |

### Inventario
| Modelo | Para qué | Notas |
|---|---|---|
| `Inventory` | Stock y costo por producto | `productId` único. `avgCost` = WAC. `version` para optimistic locking |
| `StockMovement` | Auditoría de todo lo que entra y sale | `MovementType`: `PURCHASE`, `SALE`, `ADJUSTMENT`, `RETURN`, `PRODUCTION`, `COST_CORRECTION` |

### Ventas
| Modelo | Para qué | Notas |
|---|---|---|
| `Order` | Pedido B2B **y** venta POS | Se distinguen por `channel` (`LOCAL` \| `DISTRIBUIDORA`) |
| `OrderItem` | Línea | Congela `listPrice` (lista), `unitPrice` (cobrado) y `unitCost` (WAC del momento) |
| `Payment` | Cobro | `PaymentMethod`: `CASH`, `CARD`, `QR`, `TRANSFER`, `ACCOUNT`. `amount` incluye el recargo; `surcharge` lo aísla |

### Caja
| Modelo | Para qué | Notas |
|---|---|---|
| `CashSession` | Turno de caja | Una abierta por usuario **y canal** |
| `CashMovement` | Retiro o pago desde la caja | `SUPPLIER` y `SALARY` crean además un `Expense` (`expenseId`, único) |

### Logística y gastos
| Modelo | Para qué | Notas |
|---|---|---|
| `Driver` | Repartidor | Sin login. Solo para medir reparto por persona |
| `DeliveryRoute` | Hoja de ruta | Agrupa `Order` por chofer/vehículo/fecha |
| `Expense` | Gasto operativo | `ExpenseCategory` incluye `SUPPLIERS` y `SALARIES`, que llegan desde la caja |

### Sistema
| Modelo | Para qué | Notas |
|---|---|---|
| `User` | Acceso | `UserRole` de 4 valores. Sin borrado: `isActive=false` |
| `Settings` | Config del negocio | Fila única. `cardSurchargePercent`: recargo fijo global para pagos con tarjeta (no editable desde caja) |
| `Invoice` | Comprobante ARCA | `isMock` default **`true`**. Ver [`feature-arca.md`](feature-arca.md) |

---

## Campos con historia

### `Inventory.version` — optimistic locking
Todo decremento lee `version`, calcula, y escribe con `WHERE version = <leído>`.
Si no afectó filas, otro proceso ganó la carrera → `StockConflictError` (409).
Es lo que evita sobrevender y corromper el WAC bajo concurrencia.

### `OrderItem.listPrice` vs `unitPrice`
`listPrice` es el precio de la lista, `unitPrice` lo efectivamente cobrado. Se
congelan **los dos** para poder medir cuánto se descuenta y a quién.

### `OrderItem.unitCost`
Snapshot del `Inventory.avgCost` al momento de vender. Sin esto, recalcular el
margen histórico daría el costo de hoy, no el de la venta.

### `Payment.amount` vs `Payment.surcharge`
`amount` = base + recargo (lo que se le pasó a la tarjeta). `surcharge` = solo el
recargo. `Order.total` queda en la **base**. Por eso los reportes distinguen
"Total" de "Cobrado", y no cuadran a propósito cuando hubo recargo.

### `AccountTransaction.amount` y `.balance`
`balance` es el saldo corrido **después** del asiento, para poder leer la deuda en
O(1) (la fila con mayor `seq`).

`amount` va **con signo**, y no coincide con lo que dicen los docs viejos:

| `type` | Signo de `amount` | Efecto en `balance` |
|---|---|---|
| `CHARGE` | positivo | sube la deuda |
| `PAYMENT` | **negativo** | baja la deuda |
| `CREDIT_NOTE` | **negativo** | baja la deuda |
| `ADJUSTMENT` | el que le pasen | sube o baja |

Así que sumar `amount` de un período da la variación neta directamente, pero
**mostrar `amount` crudo en pantalla necesita `Math.abs()`** o se ven pagos en
negativo. `balance` puede quedar negativo: es saldo a favor del cliente.

### `Invoice.isMock`
Default `true` a propósito: sin origen declarado se asume simulado, nunca real.
Falla hacia el lado seguro mientras ARCA está mockeada.

### `Invoice @@unique([puntoDeVenta, numero, type])`
Impide dos comprobantes con el mismo número. Una colisión por concurrencia cae al
`catch` y queda como `ERROR` con `numero = null` — ruidoso, no silencioso.
`numero` es nullable, así que varios `ERROR` conviven.

---

## Trampas

### `updatedAt` necesita DEFAULT
Toda tabla nueva necesita `DEFAULT now()` explícito en `updatedAt` o todo INSERT
de la app falla. El porqué, en
[el README de migraciones](../../packages/database/prisma/migrations/README.md).

### Los timestamps son naive en UTC
El contenedor no fija `TZ`, así que `now()` escribe UTC sin offset. Todo corte por
día calendario se hace a **UTC−3** con los helpers de `src/lib/pos-invoicing.js`.
Un corte en UTC manda las ventas de la noche al día siguiente.

### Migraciones idempotentes
Producción viene de un pasado con `prisma db push`, así que el historial no
describe exactamente el estado real. Toda migración usa `ADD COLUMN IF NOT
EXISTS`, `ALTER TYPE ... ADD VALUE IF NOT EXISTS` y `CREATE TYPE` dentro de un
bloque `DO`. Ver [el README de migraciones](../../packages/database/prisma/migrations/README.md).

---

## Orden de un cambio de schema

**La app no migra sola**, y nunca `drizzle-kit push` / `drizzle-kit migrate`.
Los pasos están en
[`packages/database/prisma/migrations/README.md`](../../packages/database/prisma/migrations/README.md).
