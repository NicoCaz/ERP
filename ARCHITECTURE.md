# Sede de Bebidas OS — Arquitectura del Sistema

## Visión General

Sistema ERP para distribuidora de bebidas y hielo en Argentina.
Opera dos canales: **B2B** (distribución mayorista con cuentas corrientes, hojas de ruta y listas de precios diferenciadas) y **Local** (venta minorista en mostrador con POS rápido).

Tres superficies de usuario separadas:
- **Admin / Backoffice** — gestión completa (catálogo, inventario, clientes, logística, reportes, ARCA)
- **Caja Local (POS)** — venta rápida minorista estilo cobrando.app
- **Caja Distribuidora** — venta mayorista con sesión de caja, cuenta corriente, Factura C

Facturación electrónica opcional ante **ARCA** (ex-AFIP): Factura C para monotributista.

---

## Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| Backend API | NestJS, TypeScript strict |
| Frontend Admin | SvelteKit, Svelte 5, Tailwind CSS (`erp-frontend`) |
| Frontend POS | SvelteKit, Svelte 5, Tailwind CSS (`pos-frontend`) |
| Base de datos | PostgreSQL + Prisma ORM |
| Monorepo | pnpm workspaces + Turborepo |

---

## Estructura del Monorepo

```
apps/
  backend/           → API REST (NestJS)
  erp-frontend/      → Panel de gestión / Backoffice (SvelteKit)
  pos-frontend/      → Caja Local + Caja Distribuidora (SvelteKit)
packages/
  database/          → Schema Prisma + PrismaClient (@sede/database)
docs/
  specs/             → Feature specs para desarrollo guiado por especificación
```

---

## Superficies y Roles

| Superficie | App | Roles Permitidos | Puerto Dev |
|-----------|-----|-----------------|------------|
| Admin / Backoffice | `erp-frontend` | `PROPIETARIO`, `ADMIN` | 5173 |
| Caja Local (POS) | `pos-frontend` `/` | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL` | 5174 |
| Caja Distribuidora | `pos-frontend` `/distribuidora` | `PROPIETARIO`, `ADMIN`, `CAJERO_DISTRIBUIDORA` | 5174 |

### Roles

```
PROPIETARIO          → Acceso total a las tres superficies
ADMIN                → Acceso total (sin config de owner, para futuro)
CAJERO_LOCAL         → Solo caja local (POS minorista)
CAJERO_DISTRIBUIDORA → Solo caja distribuidora
```

Spec detallado: [`docs/specs/feature-surfaces.md`](docs/specs/feature-surfaces.md)

---

## Decisiones de Diseño

| Decisión | Resolución | Justificación |
|----------|-----------|---------------|
| Solo unidades | Cada SKU = una unidad de stock. Sin packs / BOM | El negocio vende unidades; packs no se usan |
| Envases retornables | **No se modelan.** El negocio no maneja retornables | Decidido 2026-07: si aparecen, se agregan como producto |
| Producción de hielo | Ingreso manual/batch del producto final, sin BOM. El batch registra `unitCost` (hoy ≈ $200/bolsa, editable) para alimentar el WAC | No justifica un módulo de producción; el costo se carga por batch |
| Costo de mercadería | Promedio ponderado (WAC) en `Inventory.avgCost`, recalculado en cada compra. Snapshot congelado en `OrderItem.unitCost` | Margen real por venta sin trackear lotes (FIFO se descartó por complejidad) |
| Descuentos visibles | `OrderItem.listPrice` (precio de cascada) se congela siempre, además del `unitPrice` cobrado | Análisis de descuentos: cuánto se regala, a quién |
| Gastos operativos | Modelo `Expense` plano con categorías (combustible, luz, alquiler, sueldos, mantenimiento) | Ganancia real = ventas − COGS − gastos. Todo en efectivo |
| Repartidores | Entidad `Driver` mínima (nombre, teléfono) referenciada por `DeliveryRoute` | Reportes por repartidor sin texto libre. Sin login/usuarios |
| Listas de precios | Solo dos: **Local** (default, POS) y **Mayorista** (todo B2B). `ClientSpecialPrice` para excepciones puntuales | Simplifica gestión; el negocio solo necesita precio minorista y mayorista |
| Fotos de productos | `Product.imageUrl` (URL). Se muestra en admin y POS | Sin upload server, URL directa |
| Stock mínimo | `Product.minStock`. Alerta en admin y POS cuando stock < minStock | Control de reposición |
| Montos sueltos | Producto genérico "Monto Ajuste" (`isStockManaged=false`) | POS puede cobrar montos libres sin decrementar stock |
| Configuración | Modelo `Settings`: businessName, address, phone, ticketFooter, whatsappNumber | Ticket imprimible y catálogo WhatsApp |
| Cuentas corrientes | Ledger con `AccountTransaction` y running balance | Lectura O(1) del saldo; escrituras serializadas por cliente |
| Rutas de reparto | `DeliveryRoute` agrupa `Order` por chofer/vehículo/fecha | Permite trackear mercadería en la calle |
| Claves primarias | UUID v4 vía `gen_random_uuid()` de PostgreSQL | IDs estables sin depender de secuencias compartidas |
| Soft deletes | `isActive` catálogo; `status=CANCELLED` pedidos y gastos | Nunca DELETE físico en datos transaccionales |
| Dinero | `Decimal(12,2)` en pesos argentinos (ARS). Sin multi-moneda | Todo monto monetario ≥ 0, salvo `AccountTransaction.balance` (puede ser negativo = saldo a favor del cliente; raro). El sentido debe/haber lo da el `type` del ledger, no un signo en `amount` |
| Optimistic locking | Campo `version` en `Inventory` | Previene sobreventa / WAC corrupto bajo concurrencia |
| Auth + Roles | `User` con `role` enum + JWT Bearer. Guard global + RolesGuard | Cuatro roles: PROPIETARIO, ADMIN, CAJERO_LOCAL, CAJERO_DISTRIBUIDORA |
| POS como Order | La venta POS genera un `Order` con `channel=LOCAL`, no un modelo separado | Reutiliza inventory, reports, y auditoría. Se distingue por `SalesChannel` |
| Sesiones de caja | `CashSession` con apertura/cierre de efectivo, vinculada a usuario y canal | Cada caja física = un usuario. Control de efectivo por turno |
| Facturación ARCA | Solo Factura C (tipo 11). Monotributista. Port/adapter pattern | WSAA + WSFEv1. Adapter fake para dev sin certs. Opcional por venta |

---

## Bounded Contexts (Módulos NestJS)

El backend se divide en módulos de dominio, cada uno con responsabilidades estrictas:

### 1. CatalogModule — El Catálogo
- **Spec:** [`docs/specs/feature-catalog.md`](docs/specs/feature-catalog.md)
- **Modelos:** `Category`, `Product`, `PriceTier`, `ProductPrice`
- **Rol:** ABM de productos, categorías y listas de precios. Solo unidades (sin packs). Soft-delete de listas vía `isActive`.
- **Dependencias:** Ninguna.

### 2. ClientModule — Los Clientes
- **Spec:** [`docs/specs/feature-client.md`](docs/specs/feature-client.md)
- **Modelos:** `Client`, `ClientSpecialPrice`, `AccountTransaction`
- **Rol:** CRUD de clientes y gestión del ledger de cuentas corrientes. **Único módulo autorizado a tocar `AccountTransaction`.**
- **Exporta:** `LedgerService`

### 3. InventoryModule — El Stock
- **Spec:** [`docs/specs/feature-inventory.md`](docs/specs/feature-inventory.md)
- **Modelos:** `Inventory`, `StockMovement`
- **Rol:** Guardián del stock. Implementa optimistic locking. **Único módulo que toca la tabla `Inventory`.**
- **Exporta:** `InventoryService`

### 4. SalesModule — Las Ventas B2B
- **Spec:** [`docs/specs/feature-sales.md`](docs/specs/feature-sales.md)
- **Modelos:** `Order`, `OrderItem`, `Payment`, `DeliveryRoute`, `Driver`, `Expense`
- **Rol:** Orquestador de ventas B2B. Coordina transacciones distribuidas entre módulos. También ABM de repartidores y gastos.
- **Importa:** `InventoryModule`, `ClientModule`

### 5. PosModule — La Caja (POS)
- **Spec:** [`docs/specs/feature-pos.md`](docs/specs/feature-pos.md)
- **Modelos:** `CashSession`
- **Rol:** Venta rápida en mostrador (local) y caja distribuidora. Sesiones de caja. Genera `Order` con channel LOCAL/DISTRIBUIDORA.
- **Importa:** `InventoryModule`, `ArcaModule` (opcional)

### 6. ArcaModule — Facturación Electrónica
- **Spec:** [`docs/specs/feature-arca.md`](docs/specs/feature-arca.md)
- **Modelos:** `Invoice`
- **Rol:** Emisión de Factura C ante ARCA (WSAA + WSFEv1). Port/adapter pattern.
- **Exporta:** `ArcaService`

### 7. ReportsModule — Las Analíticas
- **Spec:** [`docs/specs/feature-reports.md`](docs/specs/feature-reports.md)
- **Modelos:** Ninguno. Solo lectura sobre las tablas de los demás módulos.
- **Rol:** Ventas por producto/cliente/día, márgenes, descuentos, P&L (ganancia real), desempeño de repartidores, valorización de stock.
- **Importa:** Solo `@sede/database`. No muta datos.

### 8. AuthModule — Acceso
- **Spec:** [`docs/specs/feature-auth.md`](docs/specs/feature-auth.md)
- **Modelos:** `User`
- **Rol:** Login JWT con roles. Guard global + RolesGuard sobre el resto de módulos.
- **Importa:** Solo `@sede/database`.

### 9. UsersModule — Gestión de Usuarios
- **Rol:** CRUD de usuarios (crear, listar, cambiar rol, activar/desactivar). Admin-only.
- **Importa:** Solo `@sede/database`.

### 10. SettingsModule — Configuración del Negocio
- **Modelos:** `Settings`
- **Rol:** Configuración del ticket (nombre, dirección, footer), WhatsApp para catálogo público.
- **Importa:** Solo `@sede/database`.

### Grafo de Dependencias

```mermaid
graph TD
    Sales["SalesModule<br/>(B2B Orquestador)"]
    Pos["PosModule<br/>(Caja/POS)"]
    Arca["ArcaModule<br/>(Facturación)"]
    Inventory["InventoryModule<br/>(Stock)"]
    Client["ClientModule<br/>(Cuentas)"]
    Catalog["CatalogModule<br/>(Catálogo)"]
    Auth["AuthModule<br/>(JWT + Roles)"]
    DB["@sede/database<br/>(PrismaClient)"]

    Reports["ReportsModule<br/>(Analíticas, read-only)"]

    Sales -->|importa| Inventory
    Sales -->|importa| Client
    Pos -->|importa| Inventory
    Pos -->|importa| Arca
    Sales --> DB
    Pos --> DB
    Arca --> DB
    Inventory --> DB
    Client --> DB
    Catalog --> DB
    Reports -->|solo lectura| DB
    Auth --> DB
    Auth -.->|guarda| Sales
    Auth -.->|guarda| Pos
    Auth -.->|guarda| Inventory
    Auth -.->|guarda| Client
    Auth -.->|guarda| Catalog
    Auth -.->|guarda| Reports
    Auth -.->|guarda| Arca
```

> **Regla:** `SalesModule` importa Inventory + Client. `PosModule` importa Inventory + Arca. Ningún módulo importa a `SalesModule`, `PosModule`, ni `ReportsModule`. Catálogo e Inventory son independientes (solo unidades). `AuthModule` no importa dominio; el resto exige JWT + roles.

---

## Patrón Transaccional

El desafío técnico principal: crear un pedido B2B o una venta POS toca múltiples tablas atómicamente.

### Pedido B2B
```
┌─────────────────────────────────────────────────────────┐
│                  prisma.$transaction(tx)                │
│                                                         │
│  1. Crear Order + OrderItems (tx)                       │
│  2. InventoryService.decrementStock(tx, items)          │
│  3. LedgerService.charge(tx, clientId, total)           │
│  4. Crear Payments (tx)                                 │
│                                                         │
│  ROLLBACK automático si cualquier paso falla            │
└─────────────────────────────────────────────────────────┘
```

### Venta POS
```
┌─────────────────────────────────────────────────────────┐
│                  prisma.$transaction(tx)                │
│                                                         │
│  1. Verificar CashSession abierta                       │
│  2. Resolver precios (PriceTier default)                │
│  3. Crear Order (channel=LOCAL) + Items (tx)            │
│  4. InventoryService.decrementStock(tx, items)          │
│  5. Crear Payments (tx)                                 │
│  6. (Opcional) Solicitar CAE via ArcaService            │
│                                                         │
│  ROLLBACK automático si cualquier paso falla            │
└─────────────────────────────────────────────────────────┘
```

**Requisito obligatorio:** Los servicios `InventoryService` y `LedgerService` deben aceptar un `PrismaClient` transaccional (`tx`) como primer parámetro. Nunca usan el cliente global dentro de una transacción.

---

## Resolución de Precios — Dos Listas

Solo existen dos listas de precios: **Local** (default, POS) y **Mayorista** (B2B).

### POS Local
Siempre usa la lista **Local** (`isDefault=true`). Sin override manual de precio.

### Pedido B2B
Cascada de prioridad para resolver `listPrice`:
1. **`ClientSpecialPrice`** → precio negociado para ese cliente + producto (excepción rara)
2. **`ProductPrice` del tier Mayorista** → precio mayorista estándar
3. **`ProductPrice` del tier Local** → fallback si Mayorista no tiene precio
4. **`unitPrice` en el DTO** (si viene) → override manual del vendedor; si no, `unitPrice = listPrice`

El `listPrice` siempre se congela para análisis de descuentos.

---

## Estructura del Backend (NestJS)

```
apps/backend/src/
├── main.ts
├── app.module.ts                      ← Importa Auth + módulos de dominio
├── common/
│   ├── exceptions/                    ← Excepciones de negocio personalizadas
│   ├── filters/                       ← BusinessExceptionFilter
│   └── types/                         ← Tipos compartidos (PrismaTransaction, etc.)
├── auth/
│   ├── auth.module.ts
│   ├── auth.controller.ts
│   ├── auth.service.ts
│   ├── jwt.strategy.ts
│   ├── auth.guard.ts                  ← Global / Bearer
│   ├── roles.guard.ts                 ← RolesGuard por endpoint
│   ├── roles.decorator.ts             ← @Roles(...)
│   └── dto/
├── catalog/
│   ├── catalog.module.ts
│   ├── catalog.service.ts
│   ├── controllers/
│   └── dto/
├── client/
│   ├── client.module.ts
│   ├── client.controller.ts
│   ├── client.service.ts
│   ├── ledger.service.ts              ← Exportado para SalesModule
│   └── dto/
├── inventory/
│   ├── inventory.module.ts
│   ├── inventory.controller.ts
│   ├── inventory.service.ts           ← Exportado para SalesModule y PosModule
│   └── dto/
├── sales/
│   ├── sales.module.ts
│   ├── order.controller.ts
│   ├── order.service.ts               ← Orquestador transaccional B2B
│   ├── delivery-route.controller.ts
│   ├── delivery-route.service.ts
│   ├── driver.controller.ts
│   ├── driver.service.ts
│   ├── expense.controller.ts
│   ├── expense.service.ts
│   └── dto/
├── pos/
│   ├── pos.module.ts
│   ├── pos.controller.ts
│   ├── pos.service.ts                 ← Orquestador POS
│   ├── cash-session.controller.ts
│   ├── cash-session.service.ts
│   ├── dto/
│   └── exceptions/
├── arca/
│   ├── arca.module.ts
│   ├── arca.service.ts
│   ├── invoice.controller.ts
│   ├── invoice.service.ts
│   ├── ports/
│   │   └── arca.port.ts               ← Interface
│   ├── adapters/
│   │   ├── arca-soap.adapter.ts       ← Real SOAP
│   │   └── arca-fake.adapter.ts       ← Tests/dev
│   ├── dto/
│   └── exceptions/
└── reports/
    ├── reports.module.ts
    ├── reports.controller.ts
    └── reports.service.ts             ← Solo lectura, queries agregadas
```

---

## Workflow de Desarrollo (Spec-Driven)

1. Leer el feature spec del módulo (`docs/specs/feature-*.md`).
2. Generar código con el agente de IA usando el spec como contexto.
3. Verificar que el código generado cumple con las reglas de `AGENTS.md`.
4. Correr tests y validaciones.
5. Marcar tareas completadas en `TODO.md`.

---

## Pendientes de Definición

- [x] Auth básica `User` + password (JWT) — ver `feature-auth.md`
- [x] Roles / permisos por usuario — ver `feature-surfaces.md`
- [x] POS / Caja local y distribuidora — ver `feature-pos.md`
- [x] Integración con ARCA (Factura C) — ver `feature-arca.md`
- [x] Dos listas de precios: Local + Mayorista
- [x] Fotos, stock mínimo, montos sueltos, configuración de ticket
- [x] Gestión de usuarios (CRUD admin)
- [x] Reportes con export CSV
- [x] Historial de compras con usuario, movimientos con resumen, inventario valorizado
- [x] Consultar precio en POS, monto suelto
- [ ] Catálogo público + WhatsApp — ver `feature-catalog-publico.md` (specced)
- [ ] Combos / venta por peso — ver `feature-combos-peso.md` (specced)
- [ ] Estrategia multi-sucursal (si aplica)
- [ ] Factura A/B (Responsable Inscripto) — futuro
