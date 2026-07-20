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
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  prices              ProductPrice[]
  inventory           Inventory?
  stockMovements      StockMovement[]
  orderItems          OrderItem[]
  clientSpecialPrices ClientSpecialPrice[]
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `sku` | String unique | Código de producto. Inmutable post-creación |
| `unitLabel` | String | "unidad", "botella", "cajón", "bolsa", etc. Solo unidades — sin packs |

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
  id           String   @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  name         String
  businessName String?
  cuit         String?  @unique
  phone        String?
  email        String?
  address      String?
  priceTierId  String   @db.Uuid
  priceTier    PriceTier @relation(fields: [priceTierId], references: [id])
  creditLimit  Decimal  @default(0) @db.Decimal(12, 2)
  isActive     Boolean  @default(true)
  createdAt    DateTime @default(now())
  updatedAt    DateTime @updatedAt

  orders              Order[]
  specialPrices       ClientSpecialPrice[]
  accountTransactions AccountTransaction[]
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `businessName` | String? | Razón social (si es empresa) |
| `cuit` | String? unique | CUIT argentino (XX-XXXXXXXX-X) |
| `priceTierId` | UUID | Lista de precios por defecto del cliente |
| `creditLimit` | Decimal | Default `0` = sin tope. Se puede poner límite después en el perfil del cliente (`> 0`) |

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
  clientId    String          @db.Uuid
  client      Client          @relation(fields: [clientId], references: [id])
  type        TransactionType
  amount      Decimal         @db.Decimal(12, 2)
  balance     Decimal         @db.Decimal(12, 2)
  description String?
  orderId     String?         @db.Uuid
  order       Order?          @relation(fields: [orderId], references: [id])
  createdAt   DateTime        @default(now())

  @@index([clientId, createdAt])
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `amount` | Decimal | Siempre positivo. El signo lo determina el `type` |
| `balance` | Decimal | **Running balance** — saldo del cliente después de esta transacción |
| `orderId` | UUID? | Referencia al pedido que generó el cargo (para CHARGE y CREDIT_NOTE) |

> **Running balance:** CHARGE suma, PAYMENT/CREDIT_NOTE restan. El saldo actual es el `balance` del último registro del cliente.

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
  updatedAt DateTime @updatedAt
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `productId` | UUID unique | Una fila por producto (no por ubicación — single-location) |
| `avgCost` | Decimal | **Costo promedio ponderado (WAC).** Se recalcula en cada compra. Ver `feature-inventory.md` |
| `version` | Int | **Optimistic locking.** Se incrementa en cada update. El UPDATE usa `WHERE version = expected` |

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

  @@index([productId, createdAt])
  @@index([type, createdAt])
}
```

Audit trail inmutable. `quantity` positivo = entrada, negativo = salida. `unitCost` es el costo unitario pagado (obligatorio en PURCHASE, snapshot del `avgCost` en SALE, null en el resto si no aplica).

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
  createdAt       DateTime     @default(now())
  updatedAt       DateTime     @updatedAt

  items               OrderItem[]
  payments            Payment[]
  accountTransactions AccountTransaction[]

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

#### Payment

```prisma
model Payment {
  id        String        @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderId   String        @db.Uuid
  order     Order         @relation(fields: [orderId], references: [id])
  method    PaymentMethod
  amount    Decimal       @db.Decimal(12, 2)
  createdAt DateTime      @default(now())
}
```

Permite **split payments**: mitad efectivo + mitad tarjeta. La suma de todos los payments de un order debe ser igual al `order.total`.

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
  createdAt    DateTime            @default(now())
  updatedAt    DateTime            @updatedAt

  orders Order[]

  @@index([driverId, date])
}
```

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

## Resumen de Tipos Monetarios

**Moneda única: pesos argentinos (ARS).** No hay campo `currency` ni multi-moneda.

Todos los campos monetarios usan `Decimal @db.Decimal(12, 2)` y se almacenan **siempre ≥ 0**. Nunca Float ni Number nativo para plata.

- En el ledger (`AccountTransaction`): `amount` siempre positivo; CHARGE sube deuda, PAYMENT/CREDIT_NOTE la baja (vía `type`).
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
