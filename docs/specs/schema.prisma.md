# Spec: Schema de Prisma

## Referencia

Este documento es la especificación del schema de Prisma que vive en `packages/database/prisma/schema.prisma`. Es la **fuente de verdad** del modelo de datos antes de generar el archivo `.prisma`.

---

## Configuración Base

```prisma
generator client {
  provider = "prisma-client-js"
}

datasource db {
  provider = "postgresql"
  url      = env("DATABASE_URL")
}
```

---

## Enums

```prisma
enum OrderStatus {
  PENDING      // Pedido creado, pendiente de confirmación
  CONFIRMED    // Confirmado, listo para entregar
  DELIVERED    // Entregado al cliente
  CANCELLED    // Cancelado (soft delete transaccional)
}

enum PaymentMethod {
  CASH         // Efectivo
  CARD         // Tarjeta de débito/crédito
  TRANSFER     // Transferencia bancaria
  ACCOUNT      // Cuenta corriente (genera deuda en el ledger)
}

enum MovementType {
  PURCHASE         // Ingreso por compra a proveedor
  SALE             // Egreso por venta
  ADJUSTMENT       // Ajuste manual (inventario, rotura, etc.)
  RETURN           // Devolución (cancelación de pedido)
  PRODUCTION       // Ingreso por producción (hielo)
  COST_CORRECTION  // Corrección manual del avgCost (quantity=0, unitCost=nuevo valor)
}

enum TransactionType {
  CHARGE       // Cargo por venta a cuenta corriente (aumenta deuda)
  PAYMENT      // Pago del cliente (reduce deuda)
  CREDIT_NOTE  // Nota de crédito (reduce deuda, por cancelación)
  ADJUSTMENT   // Ajuste manual de saldo
}

enum DeliveryRouteStatus {
  PENDING      // Ruta creada, sin salir
  IN_PROGRESS  // En camino
  COMPLETED    // Ruta finalizada
  CANCELLED    // Ruta cancelada
}

enum ExpenseCategory {
  FUEL         // Combustible
  UTILITIES    // Luz, agua, internet
  RENT         // Alquiler
  SALARIES     // Sueldos
  MAINTENANCE  // Mantenimiento (vehículos, freezers)
  OTHER        // Otros
}

enum ExpenseStatus {
  ACTIVE       // Gasto vigente
  CANCELLED    // Anulado (carga errónea) — no se borra la fila
}
```

---

## Modelos

### Catálogo

#### Category

```prisma
model Category {
  id        String     @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name      String
  parentId  String?    @db.Uuid
  parent    Category?  @relation("CategoryTree", fields: [parentId], references: [id])
  children  Category[] @relation("CategoryTree")
  products  Product[]
  isActive  Boolean    @default(true)
  createdAt DateTime   @default(now())
  updatedAt DateTime   @updatedAt
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `parentId` | UUID? | Self-relation para subcategorías. `null` = categoría raíz |
| `isActive` | Boolean | Soft delete. `false` = categoría deshabilitada |

> **⚠️ Validación de ciclos:** La capa de dominio **debe** validar al crear/actualizar una categoría que `parentId` no genere un ciclo en el árbol (A → B → A). Prisma no puede expresar esta restricción; se implementa en el servicio recorriendo la cadena de padres antes de persistir.

#### Product

```prisma
model Product {
  id           String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  sku          String    @unique
  name         String
  description  String?
  categoryId   String    @db.Uuid
  category     Category  @relation(fields: [categoryId], references: [id])
  unitLabel    String    @default("unidad")
  isActive     Boolean   @default(true)
  version      Int       @default(0)
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  prices              ProductPrice[]
  inventory           Inventory?
  stockMovements      StockMovement[]
  orderItems          OrderItem[]
  clientSpecialPrices ClientSpecialPrice[]

  @@index([categoryId])
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `sku` | String unique | Código de producto. Inmutable post-creación |
| `unitLabel` | String | "unidad", "botella", "cajón", "bolsa", etc. Solo unidades — sin packs |
| `version` | Int | **Optimistic locking.** Se incrementa en cada update. El UPDATE usa `WHERE version = expected` |

#### PriceTier

```prisma
model PriceTier {
  id        String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name      String   @unique
  isDefault Boolean  @default(false)
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  productPrices ProductPrice[]
  clients       Client[]
  orders        Order[]
}
```

Listas de precios: "Mostrador", "Kiosco", "Balneario", "Mayorista". Solo una puede ser `isDefault=true`. Soft-delete vía `isActive=false` (`DELETE /api/price-tiers/:id`). No se puede desactivar la lista default.

#### ProductPrice

```prisma
model ProductPrice {
  id          String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  productId   String    @db.Uuid
  product     Product   @relation(fields: [productId], references: [id])
  priceTierId String    @db.Uuid
  priceTier   PriceTier @relation(fields: [priceTierId], references: [id])
  price       Decimal   @db.Decimal(12, 2)
  createdAt   DateTime  @default(now())
  updatedAt   DateTime  @updatedAt

  @@unique([productId, priceTierId])
}
```

Tabla pivote producto × lista de precios. `Decimal(12,2)` para valores monetarios.

---

### Clientes

#### Client

```prisma
model Client {
  id              String    @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name            String
  businessName    String?
  cuit            String?   @unique
  phone           String?
  email           String?
  address         String?
  priceTierId     String    @db.Uuid
  priceTier       PriceTier @relation(fields: [priceTierId], references: [id])
  creditLimit     Decimal   @default(0) @db.Decimal(12, 2)
  unlimitedCredit Boolean   @default(false)
  isActive        Boolean   @default(true)
  version         Int       @default(0)
  createdAt       DateTime  @default(now())
  updatedAt       DateTime  @updatedAt

  orders              Order[]
  specialPrices       ClientSpecialPrice[]
  accountTransactions AccountTransaction[]

  @@index([priceTierId])
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `businessName` | String? | Razón social (si es empresa) |
| `cuit` | String? unique | CUIT argentino (XX-XXXXXXXX-X). Unicidad con `null`: PostgreSQL permite múltiples `null` en columnas unique, por lo tanto varios clientes sin CUIT pueden coexistir. La capa de dominio debe validar formato cuando se provee |
| `priceTierId` | UUID | Lista de precios por defecto del cliente |
| `creditLimit` | Decimal | Tope de deuda. Default `0` = **sin crédito** (paga al contado). `> 0` = tope en ARS |
| `unlimitedCredit` | Boolean | Default `false`. `true` = crédito ilimitado (ignora `creditLimit`) |
| `version` | Int | **Optimistic locking.** Previene actualizaciones concurrentes (ej: dos vendedores editando el mismo cliente) |

#### ClientSpecialPrice

```prisma
model ClientSpecialPrice {
  id        String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  clientId  String  @db.Uuid
  client    Client  @relation(fields: [clientId], references: [id])
  productId String  @db.Uuid
  product   Product @relation(fields: [productId], references: [id])
  price     Decimal @db.Decimal(12, 2)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  @@unique([clientId, productId])
}
```

Precio negociado individualmente para un cliente + producto. Tiene prioridad sobre el `ProductPrice` del tier.

#### AccountTransaction

```prisma
model AccountTransaction {
  id          String          @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  seq         Int             @default(autoincrement())
  clientId    String          @db.Uuid
  client      Client          @relation(fields: [clientId], references: [id])
  type        TransactionType
  amount      Decimal         @db.Decimal(12, 2)
  balance     Decimal         @db.Decimal(12, 2)
  description String?
  orderId     String?         @db.Uuid
  order       Order?          @relation(fields: [orderId], references: [id])
  createdAt   DateTime        @default(now())
  updatedAt   DateTime        @updatedAt

  @@index([clientId, seq])
  @@index([clientId, createdAt])
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `seq` | Int autoincrement | Orden monotónico de escritura. El "último" registro se lee por `seq` desc, **NO** por `createdAt` (puede empatar en el mismo ms) |
| `amount` | Decimal | Siempre positivo. El signo lo determina el `type` |
| `balance` | Decimal | **Running balance** — saldo del cliente después de esta transacción |
| `orderId` | UUID? | Referencia al pedido que generó el cargo (para CHARGE y CREDIT_NOTE) |
| `updatedAt` | DateTime | Permite detectar correcciones manuales (ajustes de saldo). Normalmente no se edita |

> **Running balance:** CHARGE suma, PAYMENT/CREDIT_NOTE restan. El saldo actual es el `balance` del registro con mayor `seq` del cliente (secuencia monotónica; nunca ordenar por `createdAt`, que puede empatar).

---

### Inventario

#### Inventory

```prisma
model Inventory {
  id        String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  productId String   @unique @db.Uuid
  product   Product  @relation(fields: [productId], references: [id])
  quantity  Int      @default(0)
  avgCost   Decimal  @default(0) @db.Decimal(12, 2)
  version   Int      @default(0)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `productId` | UUID unique | Una fila por producto (no por ubicación — single-location) |
| `avgCost` | Decimal | **Costo promedio ponderado (WAC).** Se recalcula en cada compra. Ver `feature-inventory.md` |
| `version` | Int | **Optimistic locking.** Se incrementa en cada update. El UPDATE usa `WHERE version = expected` |

> **⚠️ Limitación single-location:** El modelo actual soporta un único almacén. Si en futuro se necesita multi-almacén, se deberá crear una tabla `Location` y reemplazar `Inventory` por `InventoryLocation` con clave compuesta `@@unique([productId, locationId])`. El campo `version` se mantendría por fila.

#### StockMovement

```prisma
model StockMovement {
  id        String       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  productId String       @db.Uuid
  product   Product      @relation(fields: [productId], references: [id])
  type      MovementType
  quantity  Int
  unitCost  Decimal?     @db.Decimal(12, 2)
  reference String?
  createdAt DateTime     @default(now())
  updatedAt DateTime     @updatedAt

  @@index([productId, createdAt])
  @@index([type, createdAt])
}
```

Audit trail. `quantity` positivo = entrada, negativo = salida. `unitCost` es el costo unitario pagado (obligatorio en PURCHASE, snapshot del `avgCost` en SALE, null en el resto si no aplica). **Mutable solo para corregir costos:** `correctPurchaseCost` reescribe el `unitCost` de un PURCHASE mal cargado (queda `updatedAt` + un movimiento `COST_CORRECTION`). El resto de los campos nunca se editan.

---

### Ventas

#### Order

```prisma
model Order {
  id              String       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderNumber     Int          @default(autoincrement())
  clientId        String       @db.Uuid
  client          Client       @relation(fields: [clientId], references: [id])
  status          OrderStatus  @default(PENDING)
  priceTierId     String       @db.Uuid
  priceTier       PriceTier    @relation(fields: [priceTierId], references: [id])
  subtotal        Decimal      @db.Decimal(12, 2)
  total           Decimal      @db.Decimal(12, 2)
  deliveryRouteId String?      @db.Uuid
  deliveryRoute   DeliveryRoute? @relation(fields: [deliveryRouteId], references: [id])
  notes           String?
  version         Int          @default(0)
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  items               OrderItem[]
  payments            Payment[]
  accountTransactions AccountTransaction[]

  @@index([status])
  @@index([createdAt, status])
  @@index([clientId])
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `orderNumber` | Int autoincrement | Número legible para remito/ticket. No es el PK |
| `clientId` | UUID | Cliente B2B obligatorio |
| `subtotal` / `total` | Decimal | Iguales por ahora (sin IVA). Separados para futuro |
| `deliveryRouteId` | UUID? | Se asigna post-creación al armar la hoja de ruta |
| `version` | Int | **Optimistic locking.** Previene race conditions en cambios de estado concurrentes (ej: confirmar y cancelar al mismo tiempo) |

#### OrderItem

```prisma
model OrderItem {
  id        String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderId   String  @db.Uuid
  order     Order   @relation(fields: [orderId], references: [id])
  productId String  @db.Uuid
  product   Product @relation(fields: [productId], references: [id])
  quantity  Int
  listPrice Decimal @db.Decimal(12, 2)
  unitPrice Decimal @db.Decimal(12, 2)
  unitCost  Decimal @db.Decimal(12, 2)
  subtotal  Decimal @db.Decimal(12, 2)

  @@index([productId])
}
```

| Campo | Notas |
|-------|-------|
| `listPrice` | Precio de lista resuelto por la cascada (tier/precio especial), **antes** de cualquier override manual. Permite analizar descuentos: `listPrice - unitPrice` |
| `unitPrice` | Precio efectivamente cobrado (puede ser override del vendedor) |
| `unitCost` | Snapshot del `Inventory.avgCost` al momento de la venta. Margen del ítem = `(unitPrice - unitCost) × quantity` |
| `subtotal` | `unitPrice × quantity` |

Todos se **congelan** al momento de la venta. Si el precio o costo cambia después, los pedidos históricos no se afectan.

> **Nota:** `OrderItem` no lleva `version` ni `updatedAt` porque es inmutable después de la creación del pedido. Los ítems se crean atómicamente con el `Order` y no se editan individualmente.

#### Payment

```prisma
model Payment {
  id        String        @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderId   String        @db.Uuid
  order     Order         @relation(fields: [orderId], references: [id])
  method    PaymentMethod
  amount    Decimal       @db.Decimal(12, 2)
  createdAt DateTime      @default(now())
  updatedAt DateTime      @updatedAt
}
```

Permite **split payments**: mitad efectivo + mitad tarjeta. La suma de todos los payments de un order debe ser igual al `order.total`.

> **Nota:** `Payment` no lleva `version` porque no se actualiza — se crea al registrar el pago. Si se necesita anular, se cancela el `Order` completo (que revierte stock y genera `CREDIT_NOTE` en el ledger). Se añade `updatedAt` para trazabilidad.

---

### Logística

#### Driver

```prisma
model Driver {
  id        String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name      String
  phone     String?
  isActive  Boolean  @default(true)
  createdAt DateTime @default(now())
  updatedAt DateTime @updatedAt

  routes DeliveryRoute[]
}
```

Entidad mínima: identifica al repartidor para reportes (nada de texto libre). Sin usuarios/login por ahora.

#### DeliveryRoute

```prisma
model DeliveryRoute {
  id           String              @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  date         DateTime
  driverId     String              @db.Uuid
  driver       Driver              @relation(fields: [driverId], references: [id])
  vehiclePlate String?
  status       DeliveryRouteStatus @default(PENDING)
  notes        String?
  version      Int                 @default(0)
  createdAt    DateTime            @default(now())
  updatedAt    DateTime            @updatedAt

  orders Order[]

  @@index([status])
  @@index([driverId, date])
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `version` | Int | **Optimistic locking.** Previene conflictos al asignar pedidos o cambiar estado concurrentemente |

---

### Gastos Operativos

#### Expense

```prisma
model Expense {
  id          String          @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  category    ExpenseCategory
  amount      Decimal         @db.Decimal(12, 2)
  description String
  status      ExpenseStatus   @default(ACTIVE)
  date        DateTime        @default(now())
  createdAt   DateTime        @default(now())
  updatedAt   DateTime        @updatedAt

  @@index([category, date])
  @@index([date])
  @@index([status, date])
}
```

Registro simple de gastos (todos en efectivo). `date` es la fecha del gasto (puede cargarse retroactivo), `createdAt` cuándo se registró. **Nunca DELETE físico:** anular con `status=CANCELLED`. Reportes solo suman `ACTIVE`. Sin proveedor, sin comprobantes adjuntos, sin cuotas — agregar cuando duela.

---

### Auth

#### User

```prisma
model User {
  id           String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  username     String   @unique
  passwordHash String
  isActive     Boolean  @default(true)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `username` | String unique | Login. Case-sensitive |
| `passwordHash` | String | bcrypt (cost ≥ 10). Nunca guardar plain text |
| `isActive` | Boolean | Soft disable. Login falla si `false` |

Auth mínima: un solo rol implícito (operador). Sin roles/permisos por ahora. Seed: usuario `admin` con password de env `SEED_ADMIN_PASSWORD`.

> **Nota para evolución futura:** Cuando se necesiten roles, crear modelos `Role` (con `name String @unique`) y `UserRole` (pivote `@@id([userId, roleId])`). No se implementa ahora para evitar complejidad prematura.

---

## Resumen de Constraints

| Constraint | Tabla | Campos |
|-----------|-------|--------|
| `@@unique` | `ProductPrice` | `[productId, priceTierId]` |
| `@@unique` | `ClientSpecialPrice` | `[clientId, productId]` |
| `@unique` | `Product` | `sku` |
| `@unique` | `PriceTier` | `name` |
| `@unique` | `Client` | `cuit` |
| `@unique` | `Inventory` | `productId` |
| `@unique` | `User` | `username` |

## Resumen de Índices

| Tabla | Índice | Justificación |
|-------|--------|---------------|
| `Product` | `@@index([categoryId])` | Filtrar productos por categoría |
| `Client` | `@@index([priceTierId])` | Listar clientes por lista de precios |
| `AccountTransaction` | `@@index([clientId, seq])` | Lookup del último balance por cliente |
| `AccountTransaction` | `@@index([clientId, createdAt])` | Consultas históricas del ledger |
| `StockMovement` | `@@index([productId, createdAt])` | Historial de movimientos por producto |
| `StockMovement` | `@@index([type, createdAt])` | Filtrar movimientos por tipo (compras, ventas, etc.) |
| `Order` | `@@index([status])` | Filtrar pedidos solo por estado (ej: todos los PENDING) |
| `Order` | `@@index([createdAt, status])` | Reportes de ventas por rango de fecha + estado |
| `Order` | `@@index([clientId])` | Historial de pedidos por cliente |
| `OrderItem` | `@@index([productId])` | Reportes de ventas por producto |
| `DeliveryRoute` | `@@index([status])` | Filtrar rutas por estado (ej: todas las IN_PROGRESS) |
| `DeliveryRoute` | `@@index([driverId, date])` | Agenda del repartidor por fecha |
| `Expense` | `@@index([category, date])` | Reportes de gastos por categoría |
| `Expense` | `@@index([date])` | Reportes de gastos por rango de fecha |
| `Expense` | `@@index([status, date])` | Reportes excluyendo cancelados |

## Resumen de Optimistic Locking

| Tabla | Campo | Justificación |
|-------|-------|---------------|
| `Inventory` | `version` | Mutaciones de stock concurrentes (compras, ventas, ajustes simultáneos) |
| `Product` | `version` | Edición concurrente de catálogo (nombre, precio, categoría) |
| `Client` | `version` | Edición concurrente de datos de cliente |
| `Order` | `version` | Cambios de estado concurrentes (confirmar vs cancelar) |
| `DeliveryRoute` | `version` | Asignación concurrente de pedidos a ruta / cambio de estado |

> **Patrón de uso:** Todo `UPDATE` a estas tablas debe incluir `WHERE id = :id AND version = :expectedVersion` e incrementar `version` en 1. Si el `UPDATE` afecta 0 filas, lanzar un error de concurrencia (`409 Conflict` / `OptimisticLockException`).

## Resumen de Tipos Monetarios

**Moneda única: pesos argentinos (ARS).** No hay campo `currency` ni multi-moneda.

Todos los campos monetarios usan `Decimal @db.Decimal(12, 2)` y se almacenan **siempre ≥ 0**, con **una única excepción: `AccountTransaction.balance`**, que puede quedar negativo (saldo a favor del cliente si un pago, credit note o ajuste supera la deuda, **únicamente si el cliente tiene habilitada su cuenta corriente** (`creditLimit > 0` o `unlimitedCredit = true`)). Caso raro pero admitido; no se clampea. Nunca Float ni Number nativo para plata.

- En el ledger (`AccountTransaction`): `amount` siempre positivo; CHARGE sube deuda, PAYMENT/CREDIT_NOTE la baja (vía `type`). El `balance` acumulado puede quedar negativo por un pago, credit note o ajuste que exceda la deuda, siempre que el cliente tenga habilitada su cuenta corriente.
- En ventas/gastos/precios/costos: montos positivos.
- `StockMovement.quantity` **no es plata**: es unidades (+ entrada / − salida). `unitCost` sí es ARS ≥ 0.

Campos monetarios:

- `ProductPrice.price`
- `ClientSpecialPrice.price`
- `AccountTransaction.amount`, `AccountTransaction.balance`
- `Order.subtotal`, `Order.total`
- `OrderItem.unitPrice`, `OrderItem.subtotal`
- `Payment.amount`
- `Client.creditLimit`
- `Inventory.avgCost`
- `StockMovement.unitCost`
- `OrderItem.listPrice`, `OrderItem.unitCost`
- `Expense.amount`

---

## Reglas de Validación de Dominio

Las siguientes validaciones **no se pueden expresar en el schema de Prisma** y deben implementarse en la capa de servicio (NestJS) con DTOs de `class-validator`:

### Valores monetarios no negativos

Todos los campos monetarios listados arriba deben validarse `>= 0` en el DTO de entrada, **excepto** `AccountTransaction.balance` (calculado, no recibido del cliente).

```typescript
// Ejemplo en el DTO
@IsDecimal({ decimal_digits: '0,2' })
@Min(0)
price: string; // Se convierte a Decimal en el servicio
```

### Integridad de categorías (sin ciclos)

Al crear o actualizar una `Category` con `parentId`, recorrer la cadena de padres hasta llegar a `null` (raíz). Si en algún punto se encuentra el propio `id`, rechazar con `400 Bad Request`.

### Unicidad de PriceTier default

Solo una `PriceTier` puede tener `isDefault = true`. Al marcar una como default, desmarcar la anterior en la misma transacción.

### Consistencia de pagos

Al crear `Payment[]` para un `Order`, validar que `SUM(payment.amount) === order.total`. No admitir pagos parciales (el pedido se paga completo al crearse o se asigna a cuenta corriente).

### Límite de crédito

Al crear un `Order` con `PaymentMethod.ACCOUNT`, verificar que el saldo actual del cliente + `order.total` no exceda `client.creditLimit`, salvo que `client.unlimitedCredit === true`.

### Stock suficiente

Al confirmar un `Order` (`PENDING → CONFIRMED`), verificar que cada producto tenga stock suficiente en `Inventory`. Si no, rechazar con `409 Conflict` / `InsufficientStockException`.
