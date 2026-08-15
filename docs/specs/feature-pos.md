# Feature Spec: POS — Caja Local (Minorista)

## Propósito

Venta rápida en mostrador para el local minorista. Inspirado en la UX de cobrando.app: búsqueda por scanner/nombre, Enter para agregar, doble Enter para cobrar. Cada caja física = un usuario cajero con su sesión de caja.

---

## Modelos que Posee

- `CashSession` — Sesión de caja (apertura/cierre)

### Modelos que Usa (de otros módulos)

- `Order` + `OrderItem` + `Payment` — La venta POS genera un Order con `channel = LOCAL`
- `Inventory` — Descuenta stock via `InventoryService`
- `Invoice` — Opcional, para Factura C (via `ArcaModule`)

---

## Diseño: POS Sale = Order con channel LOCAL

La venta POS **no** es un modelo separado. Es un `Order` con:
- `channel = LOCAL` (enum `SalesChannel`)
- `clientId` = Consumidor Final (client especial creado en seed con `ivaCondition = CONSUMIDOR_FINAL`)
- Pagos: solo CASH y CARD (no ACCOUNT ni TRANSFER en POS local)
- No requiere precio por tier complejo: usa el PriceTier default (Mostrador)

Esto permite reusar toda la lógica de `InventoryService.decrementStock`, los reports, y la auditoría de `StockMovement`.

---

## Dependencias

- **Importa:** `InventoryModule` (InventoryService), `ArcaModule` (opcional, para Factura C)
- **No importa:** `ClientModule` (no usa cuenta corriente en POS local)

---

## API Endpoints

### Sesiones de Caja

| Método | Ruta | Auth/Roles | Descripción | DTO | Response |
|--------|------|------------|-------------|-----|----------|
| `POST` | `/api/cash-sessions/open` | Autenticado | Abrir sesión de caja | `OpenCashSessionDto` | `CashSession` |
| `POST` | `/api/cash-sessions/close` | Autenticado | Cerrar sesión de caja | `CloseCashSessionDto` | `CashSession` |
| `GET` | `/api/cash-sessions/active` | Autenticado | Obtener sesión activa del usuario | — | `CashSession \| null` |
| `GET` | `/api/cash-sessions/:id` | `PROPIETARIO`, `ADMIN` | Detalle de sesión | — | `CashSession & { sales }` |
| `GET` | `/api/cash-sessions/summary` | Autenticado | Resumen del turno (incluye retiros) | — | `SessionSummary` |
| `GET` | `/api/cash-sessions/movements` | Autenticado | Listar retiros/pagos del turno | — | `{ movements, employees }` |
| `POST` | `/api/cash-sessions/movements` | Autenticado | Registrar retiro, pago proveedor o sueldo | `CreateCashMovementDto` | `CashMovement` |
| `POST` | `/api/cash-sessions/movements/:id/cancel` | Autenticado | Anular movimiento (y el gasto si había) | — | `CashMovement` |

### Ventas POS

| Método | Ruta | Auth/Roles | Descripción | DTO | Response |
|--------|------|------------|-------------|-----|----------|
| `POST` | `/api/pos/sales` | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL` | Crear venta POS | `CreatePosSaleDto` | `Order & { items, payments }` |
| `GET` | `/api/pos/sales` | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL` | Listar ventas de la sesión activa | Query: `?page, ?limit` | `{ data, total }` |

### Búsqueda de Productos (POS)

| Método | Ruta | Auth/Roles | Descripción | DTO | Response |
|--------|------|------------|-------------|-----|----------|
| `GET` | `/api/pos/products` | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL` | Buscar productos por barcode/nombre | Query: `?q` | `Product[]` (con precio mostrador y stock) |

---

## DTOs

### OpenCashSessionDto

```typescript
class OpenCashSessionDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  openingCash: number; // Efectivo inicial en caja
  
  @IsEnum(SalesChannel)
  channel: 'LOCAL' | 'DISTRIBUIDORA';
}
```

### CloseCashSessionDto

```typescript
class CloseCashSessionDto {
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  closingCash: number; // Efectivo contado al cierre
}
```

### CreatePosSaleDto

```typescript
class CreatePosSaleDto {
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PosSaleItemDto)
  @ArrayMinSize(1)
  items: PosSaleItemDto[];

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => PosPaymentDto)
  @ArrayMinSize(1)
  payments: PosPaymentDto[];

  @IsOptional()
  @IsBoolean()
  emitInvoice?: boolean; // Si true, emite Factura C via ARCA
}

class PosSaleItemDto {
  @IsUUID()
  productId: string;

  @IsInt()
  @Min(1)
  quantity: number;
}

class PosPaymentDto {
  @IsEnum(['CASH', 'CARD'])
  method: 'CASH' | 'CARD';

  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  amount: number;
}
```

---

## Servicios

### CashSessionService

```typescript
class CashSessionService {
  open(userId: string, dto: OpenCashSessionDto): Promise<CashSession>;
  close(userId: string, dto: CloseCashSessionDto): Promise<CashSession>;
  getActive(userId: string): Promise<CashSession | null>;
  findById(id: string): Promise<CashSession>;
}
```

#### Reglas de Sesión

1. Un usuario puede tener **solo una sesión abierta** a la vez.
2. Al abrir: se registra `openingCash` (efectivo inicial).
3. Al cerrar: se registra `closingCash` (efectivo contado). La diferencia con el esperado es informativa.
4. No se pueden hacer ventas POS sin una sesión abierta.

### PosService

```typescript
class PosService {
  createSale(userId: string, dto: CreatePosSaleDto): Promise<Order>;
  findSalesBySession(sessionId: string, filters): Promise<PaginatedResult<Order>>;
  searchProducts(query: string): Promise<ProductWithPosInfo[]>;
}
```

#### Flujo de Venta POS

```
┌──────────────────────────────────────────────────────────────┐
│                  prisma.$transaction(async (tx) => {          │
│                                                                │
│  1. Verificar sesión de caja abierta para el usuario          │
│                                                                │
│  2. Para cada item:                                            │
│     └── Resolver precio del PriceTier default (Mostrador)     │
│     └── Obtener unitCost (avgCost del inventario)             │
│                                                                │
│  3. Crear Order (channel=LOCAL, client=Consumidor Final)      │
│     └── status = CONFIRMED (no hay draft en POS)              │
│     └── cashSessionId = sesión activa                         │
│                                                                │
│  4. Descontar stock via InventoryService.decrementStock(tx)   │
│                                                                │
│  5. Crear Payments (CASH/CARD)                                │
│     └── Validar: sum(payments) === total                      │
│                                                                │
│  6. Si emitInvoice=true:                                      │
│     └── Solicitar CAE via ArcaService (async, no bloquea)     │
│     └── Crear registro Invoice (PENDING → ISSUED/ERROR)       │
│                                                                │
│  ROLLBACK si falla cualquier paso                             │
│  })                                                           │
└──────────────────────────────────────────────────────────────┘
```

---

## Schema: CashSession

```prisma
enum SalesChannel {
  LOCAL
  DISTRIBUIDORA
}

enum CashSessionStatus {
  OPEN
  CLOSED
}

model CashSession {
  id          String            @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  userId      String            @db.Uuid
  user        User              @relation(fields: [userId], references: [id])
  channel     SalesChannel
  status      CashSessionStatus @default(OPEN)
  openingCash Decimal           @db.Decimal(12, 2)
  closingCash Decimal?          @db.Decimal(12, 2)
  openedAt    DateTime          @default(now())
  closedAt    DateTime?
  createdAt   DateTime          @default(now())
  updatedAt   DateTime          @updatedAt

  orders    Order[]
  movements CashMovement[]

  @@index([userId, status])
}

enum CashMovementType {
  WITHDRAWAL  // Sacar plata (no es gasto operativo)
  SUPPLIER    // Pago a proveedor → crea Expense SUPPLIERS
  SALARY      // Pago diario a Maxi/Nico/Gero → crea Expense SALARIES
}

enum CashMovementStatus {
  ACTIVE
  CANCELLED
}

model CashMovement {
  id            String             @id @default(dbgenerated("gen_random_uuid()")) @db.Uuid
  cashSessionId String             @db.Uuid
  cashSession   CashSession        @relation(fields: [cashSessionId], references: [id])
  type          CashMovementType
  amount        Decimal            @db.Decimal(12, 2)
  description   String
  payee         String?
  expenseId     String?            @unique @db.Uuid
  expense       Expense?           @relation(fields: [expenseId], references: [id])
  status        CashMovementStatus @default(ACTIVE)
  createdAt     DateTime           @default(now())
  updatedAt     DateTime           @updatedAt

  @@index([cashSessionId, status])
}
```

### Cambios a Order

```prisma
model Order {
  // ... campos existentes
  channel       SalesChannel  @default(DISTRIBUIDORA)
  cashSessionId String?       @db.Uuid
  cashSession   CashSession?  @relation(fields: [cashSessionId], references: [id])
}
```

### Cambios a Product

```prisma
model Product {
  // ... campos existentes
  barcode String? @unique // Código de barras EAN-13
}
```

---

## UX del POS (Frontend)

### Pantalla Principal

- **Barra de búsqueda** arriba: acepta barcode (scanner) o texto libre (nombre/SKU).
- **Carrito** a la derecha: lista de items con cantidad, precio unitario, subtotal.
- **Total** prominente abajo del carrito.
- **Botón Cobrar** o doble Enter: abre modal de pago.

### Flujo

1. Cajero abre sesión de caja (ingresa efectivo inicial).
2. Escanea/busca producto → se agrega al carrito (qty=1, Enter suma otra unidad).
3. Cuando termina, presiona Enter vacío o botón Cobrar.
4. Modal de pago: efectivo (con vuelto calculado) o tarjeta.
5. Confirmar → venta registrada, carrito limpia, listo para siguiente cliente.
6. Durante el turno: F6 registra retiros, pagos a proveedor o sueldos diarios. Baja el efectivo esperado.
7. Al final del turno: cierra sesión (cuenta efectivo). `expectedCash = apertura + cobros cash − retiros`.

### Búsqueda

- Si el query parece un barcode (numérico, 8-13 dígitos): busca por `Product.barcode`.
- Si no: busca por `Product.name` o `Product.sku` (ILIKE).
- Respuesta incluye: nombre, precio mostrador, stock disponible.

---

## Excepciones

| Excepción | HTTP | Cuándo |
|-----------|------|--------|
| `NoCashSessionOpenException` | 400 | Intentar venta sin sesión de caja abierta |
| `CashSessionAlreadyOpenException` | 409 | Intentar abrir sesión cuando ya hay una abierta |
| `CashSessionAlreadyClosedException` | 409 | Intentar cerrar sesión ya cerrada |
| `CashMovementNotFoundException` | 404 | Anular un movimiento inexistente o de otra sesión |
| `CashMovementNotCancellableException` | 409 | Anular un movimiento ya CANCELLED o con caja cerrada |

---

## Reglas

1. **Sin cuenta corriente en POS local:** Solo CASH y CARD. Sin crédito, sin Consumidor Final con deuda.
2. **Consumidor Final automático:** El frontend no pide seleccionar cliente. El backend asigna el client "Consumidor Final" (seed).
3. **Stock obligatorio:** Si no hay stock suficiente, la venta falla (misma lógica de `InsufficientStockException`).
4. **Sesión requerida:** Toda venta POS requiere una `CashSession` abierta para el usuario.
5. **Precio mostrador:** Se usa el PriceTier default (Mostrador). Sin override manual de precio en POS local.
6. **Factura C opcional:** Por defecto, el ticket POS es NO fiscal. Si `emitInvoice=true`, se emite Factura C via ARCA.
7. **Retiros del turno:** `WITHDRAWAL` solo mueve efectivo (no entra a P&L). `SUPPLIER` y `SALARY` también crean `Expense` para que ganancia = ventas − COGS − gastos. No duplicar esos pagos en Gastos del admin.
