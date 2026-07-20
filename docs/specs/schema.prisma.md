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
enum OrderChannel {
  POS          // Venta mostrador (B2C)
  DISTRIBUTOR  // Venta distribuidora (B2B)
}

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
  PURCHASE     // Ingreso por compra a proveedor
  SALE         // Egreso por venta
  ADJUSTMENT   // Ajuste manual (inventario, rotura, etc.)
  RETURN       // Devolución (cancelación de pedido)
  PRODUCTION   // Ingreso por producción (hielo)
}

enum TransactionType {
  CHARGE       // Cargo por venta a cuenta corriente (aumenta deuda)
  PAYMENT      // Pago del cliente (reduce deuda)
  CREDIT_NOTE  // Nota de crédito (reduce deuda, por cancelación)
  ADJUSTMENT   // Ajuste manual de saldo
}

enum CashSessionStatus {
  OPEN         // Caja abierta, operando
  CLOSED       // Caja cerrada, arqueo realizado
}

enum CashMovementType {
  SALE         // Ingreso por venta en efectivo
  WITHDRAWAL   // Retiro de efectivo (pago a proveedor, etc.)
  DEPOSIT      // Depósito de efectivo
  ADJUSTMENT   // Ajuste (positivo o negativo)
}

enum DeliveryRouteStatus {
  PENDING      // Ruta creada, sin salir
  IN_PROGRESS  // En camino
  COMPLETED    // Ruta finalizada
  CANCELLED    // Ruta cancelada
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
  isReturnable Boolean   @default(false)
  isComposite  Boolean   @default(false)
  unitLabel    String    @default("unidad")
  isActive     Boolean   @default(true)
  createdAt    DateTime  @default(now())
  updatedAt    DateTime  @updatedAt

  prices              ProductPrice[]
  components          ProductComponent[] @relation("ParentProduct")
  partOf              ProductComponent[] @relation("ChildProduct")
  inventory           Inventory?
  stockMovements      StockMovement[]
  orderItems          OrderItem[]
  clientSpecialPrices ClientSpecialPrice[]
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `sku` | String unique | Código de producto. Inmutable post-creación |
| `isReturnable` | Boolean | `true` para envases (cajones, botellas retornables) |
| `isComposite` | Boolean | `true` para packs que se descomponen en componentes |
| `unitLabel` | String | "unidad", "botella", "cajón", "bolsa", "pack" |

#### ProductComponent

```prisma
model ProductComponent {
  id              String  @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  parentProductId String  @db.Uuid
  parentProduct   Product @relation("ParentProduct", fields: [parentProductId], references: [id])
  childProductId  String  @db.Uuid
  childProduct    Product @relation("ChildProduct", fields: [childProductId], references: [id])
  quantity        Int

  @@unique([parentProductId, childProductId])
}
```

Modela la composición de packs. Ejemplo: "Pack Coca x6" tiene un `ProductComponent` con `childProduct = Coca 500ml` y `quantity = 6`.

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

Listas de precios: "Mostrador", "Kiosco", "Balneario", "Mayorista". Solo una puede ser `isDefault=true`.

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
| `creditLimit` | Decimal | `0` = crédito ilimitado. `> 0` = límite en pesos |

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
  version   Int      @default(0)
  updatedAt DateTime @updatedAt
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `productId` | UUID unique | Una fila por producto (no por ubicación — single-location) |
| `version` | Int | **Optimistic locking.** Se incrementa en cada update. El UPDATE usa `WHERE version = expected` |

#### StockMovement

```prisma
model StockMovement {
  id        String       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  productId String       @db.Uuid
  product   Product      @relation(fields: [productId], references: [id])
  type      MovementType
  quantity  Int
  reference String?
  createdAt DateTime     @default(now())
}
```

Audit trail inmutable. `quantity` positivo = entrada, negativo = salida.

---

### Ventas

#### Order

```prisma
model Order {
  id              String       @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  orderNumber     Int          @default(autoincrement())
  clientId        String?      @db.Uuid
  client          Client?      @relation(fields: [clientId], references: [id])
  channel         OrderChannel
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
  cashMovements       CashMovement[]
  accountTransactions AccountTransaction[]
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `orderNumber` | Int autoincrement | Número legible para el ticket. No es el PK |
| `clientId` | UUID? | `null` para ventas anónimas B2C |
| `channel` | Enum | POS o DISTRIBUTOR |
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
  unitPrice Decimal @db.Decimal(12, 2)
  subtotal  Decimal @db.Decimal(12, 2)
}
```

`unitPrice` y `subtotal` se **congelan** al momento de la venta. Si el precio cambia después, los pedidos históricos no se afectan.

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

### Operaciones POS

#### CashSession

```prisma
model CashSession {
  id              String            @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  openedAt        DateTime          @default(now())
  closedAt        DateTime?
  openingBalance  Decimal           @db.Decimal(12, 2)
  closingBalance  Decimal?          @db.Decimal(12, 2)
  expectedBalance Decimal?          @db.Decimal(12, 2)
  status          CashSessionStatus @default(OPEN)
  notes           String?
  createdAt       DateTime          @default(now())
  updatedAt       DateTime          @updatedAt

  movements CashMovement[]
}
```

| Campo | Tipo | Notas |
|-------|------|-------|
| `openingBalance` | Decimal | Efectivo contado al abrir la caja |
| `closingBalance` | Decimal? | Efectivo contado al cerrar (input manual) |
| `expectedBalance` | Decimal? | Calculado: apertura + ventas + depósitos - retiros |

#### CashMovement

```prisma
model CashMovement {
  id            String           @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  cashSessionId String           @db.Uuid
  cashSession   CashSession      @relation(fields: [cashSessionId], references: [id])
  type          CashMovementType
  amount        Decimal          @db.Decimal(12, 2)
  description   String?
  orderId       String?          @db.Uuid
  order         Order?           @relation(fields: [orderId], references: [id])
  createdAt     DateTime         @default(now())
}
```

---

### Logística

#### DeliveryRoute

```prisma
model DeliveryRoute {
  id           String              @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  date         DateTime
  driverName   String
  vehiclePlate String?
  status       DeliveryRouteStatus @default(PENDING)
  notes        String?
  createdAt    DateTime            @default(now())
  updatedAt    DateTime            @updatedAt

  orders Order[]
}
```

---

## Resumen de Constraints

| Constraint | Tabla | Campos |
|-----------|-------|--------|
| `@@unique` | `ProductComponent` | `[parentProductId, childProductId]` |
| `@@unique` | `ProductPrice` | `[productId, priceTierId]` |
| `@@unique` | `ClientSpecialPrice` | `[clientId, productId]` |
| `@unique` | `Product` | `sku` |
| `@unique` | `PriceTier` | `name` |
| `@unique` | `Client` | `cuit` |
| `@unique` | `Inventory` | `productId` |

## Resumen de Tipos Monetarios

Todos los campos monetarios usan `Decimal @db.Decimal(12, 2)`. Esto incluye:

- `ProductPrice.price`
- `ClientSpecialPrice.price`
- `AccountTransaction.amount`, `AccountTransaction.balance`
- `Order.subtotal`, `Order.total`
- `OrderItem.unitPrice`, `OrderItem.subtotal`
- `Payment.amount`
- `CashSession.openingBalance`, `closingBalance`, `expectedBalance`
- `CashMovement.amount`
- `Client.creditLimit`
