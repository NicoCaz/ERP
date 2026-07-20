# Sede de Bebidas OS — Arquitectura del Sistema

## Visión General

Sistema ERP para distribuidora de bebidas y hielo en Argentina.
Opera el canal **B2B**: distribución mayorista con cuentas corrientes, hojas de ruta y listas de precios diferenciadas.

---

## Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| Backend API | NestJS, TypeScript strict |
| Frontend ERP | SvelteKit, Svelte 5, Tailwind CSS |
| Base de datos | PostgreSQL + Prisma ORM |
| Monorepo | pnpm workspaces + Turborepo |

---

## Estructura del Monorepo

```
apps/
  backend/           → API REST (NestJS)
  erp-frontend/      → Panel de gestión / Distribuidora (SvelteKit)
packages/
  database/          → Schema Prisma + PrismaClient (@sede/database)
docs/
  specs/             → Feature specs para desarrollo guiado por especificación
```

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
| Estructura de precios | Múltiples `PriceTier` + `ClientSpecialPrice` por excepción | Cubre Mostrador, Kiosco, Balneario, Mayorista y excepciones individuales |
| Cuentas corrientes | Ledger con `AccountTransaction` y running balance | Lectura O(1) del saldo; escrituras serializadas por cliente |
| Rutas de reparto | `DeliveryRoute` agrupa `Order` por chofer/vehículo/fecha | Permite trackear mercadería en la calle |
| Claves primarias | UUID v4 vía `gen_random_uuid()` de PostgreSQL | IDs estables sin depender de secuencias compartidas |
| Soft deletes | `isActive` catálogo; `status=CANCELLED` pedidos y gastos | Nunca DELETE físico en datos transaccionales |
| Dinero | `Decimal(12,2)` en pesos argentinos (ARS). Sin multi-moneda | Todo monto monetario ≥ 0, salvo `AccountTransaction.balance` (puede ser negativo = saldo a favor del cliente; raro). El sentido debe/haber lo da el `type` del ledger, no un signo en `amount` |
| Optimistic locking | Campo `version` en `Inventory` | Previene sobreventa / WAC corrupto bajo concurrencia |
| Auth | `User` + JWT Bearer (user/pass bcrypt) | Un operador; sin roles. Spec: `feature-auth.md` |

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

### 4. SalesModule — Las Ventas
- **Spec:** [`docs/specs/feature-sales.md`](docs/specs/feature-sales.md)
- **Modelos:** `Order`, `OrderItem`, `Payment`, `DeliveryRoute`, `Driver`, `Expense`
- **Rol:** Orquestador. Coordina transacciones distribuidas entre módulos. También ABM de repartidores y gastos.
- **Importa:** `InventoryModule`, `ClientModule`

### 5. ReportsModule — Las Analíticas
- **Spec:** [`docs/specs/feature-reports.md`](docs/specs/feature-reports.md)
- **Modelos:** Ninguno. Solo lectura sobre las tablas de los demás módulos.
- **Rol:** Ventas por producto/cliente/día, márgenes, descuentos, P&L (ganancia real), desempeño de repartidores, valorización de stock.
- **Importa:** Solo `@sede/database`. No muta datos.

### 6. AuthModule — Acceso
- **Spec:** [`docs/specs/feature-auth.md`](docs/specs/feature-auth.md)
- **Modelos:** `User`
- **Rol:** Login JWT. Guard global sobre el resto de módulos.
- **Importa:** Solo `@sede/database`.

### Grafo de Dependencias

```mermaid
graph TD
    Sales["SalesModule<br/>(Orquestador)"]
    Inventory["InventoryModule<br/>(Stock)"]
    Client["ClientModule<br/>(Cuentas)"]
    Catalog["CatalogModule<br/>(Catálogo)"]
    Auth["AuthModule<br/>(JWT)"]
    DB["@sede/database<br/>(PrismaClient)"]

    Reports["ReportsModule<br/>(Analíticas, read-only)"]

    Sales -->|importa| Inventory
    Sales -->|importa| Client
    Sales --> DB
    Inventory --> DB
    Client --> DB
    Catalog --> DB
    Reports -->|solo lectura| DB
    Auth --> DB
    Auth -.->|guarda| Sales
    Auth -.->|guarda| Inventory
    Auth -.->|guarda| Client
    Auth -.->|guarda| Catalog
    Auth -.->|guarda| Reports
```

> **Regla:** `SalesModule` importa Inventory + Client. Ningún módulo importa a `SalesModule` ni a `ReportsModule`. Catálogo e Inventory son independientes (solo unidades). `AuthModule` no importa dominio; el resto exige JWT.

---

## Patrón Transaccional

El desafío técnico principal: crear un pedido B2B toca múltiples tablas atómicamente.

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

**Requisito obligatorio:** Los servicios `InventoryService` y `LedgerService` deben aceptar un `PrismaClient` transaccional (`tx`) como primer parámetro. Nunca usan el cliente global dentro de una transacción.

---

## Resolución de Precios (Cascada de Prioridad)

Al crear un pedido, `listPrice` se resuelve siempre por cascada. `unitPrice` puede ser override del vendedor:

1. **`ClientSpecialPrice`** → precio negociado para ese cliente + producto
2. **`ProductPrice` del PriceTier del cliente** → lista asignada al cliente
3. **`ProductPrice` del PriceTier default** → fallback si el tier del cliente no tiene precio para ese producto
4. **`unitPrice` en el DTO** (si viene) → override manual; si no, `unitPrice = listPrice`

---

## Estructura del Backend (NestJS)

```
apps/backend/src/
├── main.ts
├── app.module.ts                      ← Importa Auth + 5 módulos de dominio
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
│   └── dto/
├── catalog/
│   ├── catalog.module.ts
│   ├── catalog.controller.ts
│   ├── catalog.service.ts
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
│   ├── inventory.service.ts           ← Exportado para SalesModule
│   └── dto/
├── sales/
│   ├── sales.module.ts
│   ├── order.controller.ts
│   ├── order.service.ts               ← Orquestador transaccional
│   ├── delivery-route.controller.ts
│   ├── delivery-route.service.ts
│   ├── driver.controller.ts
│   ├── driver.service.ts
│   ├── expense.controller.ts
│   ├── expense.service.ts
│   └── dto/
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
- [ ] Roles / permisos por usuario
- [ ] Integración con AFIP (IVA, facturación electrónica)
- [ ] Estrategia multi-sucursal (si aplica)
- [ ] Tipar interfaces response de Reports (diferido)