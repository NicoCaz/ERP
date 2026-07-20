# Sede de Bebidas OS — Arquitectura del Sistema

## Visión General

Sistema ERP/POS híbrido para distribuidora de bebidas y hielo en Argentina.
Opera en dos canales:

- **B2C (POS):** Venta al público desde el mostrador. Offline-first.
- **B2B (ERP):** Distribución mayorista con cuentas corrientes, hojas de ruta y listas de precios diferenciadas.

---

## Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| Backend API | NestJS, TypeScript strict |
| Frontend ERP | SvelteKit, Svelte 5, Tailwind CSS |
| Frontend POS | SvelteKit, Svelte 5, Tailwind CSS, offline-first (PGlite) |
| Base de datos | PostgreSQL + Prisma ORM |
| Monorepo | pnpm workspaces + Turborepo |

---

## Estructura del Monorepo

```
apps/
  backend/           → API REST (NestJS)
  erp-frontend/      → Panel de gestión / Distribuidora (SvelteKit)
  pos-frontend/      → Punto de venta, offline-first (SvelteKit)
packages/
  database/          → Schema Prisma + PrismaClient (@sede/database)
docs/
  specs/             → Feature specs para desarrollo guiado por especificación
```

---

## Decisiones de Diseño

| Decisión | Resolución | Justificación |
|----------|-----------|---------------|
| Packs vs. unidades | Pack con SKU propio + `ProductComponent` que descompone en unidades al vender | Permite al POS escanear un solo código pero descontar stock unitario |
| Envases retornables | Son un `Product` con `isReturnable=true`, se cobran como ítem extra si el cliente no devuelve | Simplifica el stock: un envase vacío es un producto más |
| Producción de hielo | Ingreso manual/batch del producto final, sin BOM | No justifica la complejidad de un módulo de producción por ahora |
| Estructura de precios | Múltiples `PriceTier` + `ClientSpecialPrice` por excepción | Cubre Mostrador, Kiosco, Balneario, Mayorista y excepciones individuales |
| Cuentas corrientes | Ledger con `AccountTransaction` y running balance | Lectura O(1) del saldo; escrituras serializadas por cliente |
| Arqueo de caja | `CashSession` + `CashMovement` | Modelo completo: apertura, cierre, retiros, depósitos |
| Rutas de reparto | `DeliveryRoute` agrupa `Order` por chofer/vehículo/fecha | Permite trackear mercadería en la calle |
| Claves primarias | UUID v4 vía `gen_random_uuid()` de PostgreSQL | Compatibilidad offline-first: el POS genera IDs sin servidor |
| Soft deletes | `isActive` para catálogo, `status=CANCELLED` para transacciones | Nunca DELETE físico en datos transaccionales |
| Dinero | `Decimal(12,2)` de Prisma en todo campo monetario | Nunca Float ni Number para operaciones financieras |
| Optimistic locking | Campo `version` en `Inventory` | Previene sobreventa bajo concurrencia |

---

## Bounded Contexts (Módulos NestJS)

El backend se divide en 4 módulos de dominio, cada uno con responsabilidades estrictas:

### 1. CatalogModule — El Catálogo
- **Spec:** [`docs/specs/feature-catalog.md`](docs/specs/feature-catalog.md)
- **Modelos:** `Category`, `Product`, `ProductComponent`, `PriceTier`, `ProductPrice`
- **Rol:** ABM de productos, categorías y listas de precios. Módulo "tonto", sin lógica de negocio compleja.
- **Dependencias:** Ninguna. Es consumido por los demás.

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
- **Modelos:** `Order`, `OrderItem`, `Payment`, `CashSession`, `CashMovement`, `DeliveryRoute`
- **Rol:** Orquestador. Coordina transacciones distribuidas entre módulos.
- **Importa:** `InventoryModule`, `ClientModule`, `CatalogModule`

### Grafo de Dependencias

```mermaid
graph TD
    Sales["SalesModule<br/>(Orquestador)"]
    Inventory["InventoryModule<br/>(Stock)"]
    Client["ClientModule<br/>(Cuentas)"]
    Catalog["CatalogModule<br/>(Catálogo)"]
    DB["@sede/database<br/>(PrismaClient)"]

    Sales -->|importa| Inventory
    Sales -->|importa| Client
    Sales -->|importa| Catalog
    Inventory -->|importa| Catalog
    Sales --> DB
    Inventory --> DB
    Client --> DB
    Catalog --> DB
```

> **Regla:** `SalesModule` importa a los otros 3. Ningún otro módulo importa a `SalesModule`. Es hoja del grafo.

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
│  4. Crear Payments + CashMovements (tx)                 │
│                                                         │
│  ROLLBACK automático si cualquier paso falla            │
└─────────────────────────────────────────────────────────┘
```

**Requisito obligatorio:** Los servicios `InventoryService` y `LedgerService` deben aceptar un `PrismaClient` transaccional (`tx`) como primer parámetro. Nunca usan el cliente global dentro de una transacción.

---

## Resolución de Precios (Cascada de Prioridad)

Cuando se crea un pedido, el precio de cada ítem se resuelve así:

1. **`unitPrice` en el DTO** → override manual del vendedor (máxima prioridad)
2. **`ClientSpecialPrice`** → precio negociado para ese cliente + producto
3. **`ProductPrice` del PriceTier del cliente** → lista asignada al cliente
4. **`ProductPrice` del PriceTier default** → lista "Mostrador" (fallback)

---

## Estructura del Backend (NestJS)

```
apps/backend/src/
├── main.ts
├── app.module.ts                      ← Importa los 4 módulos de dominio
├── common/
│   ├── exceptions/                    ← Excepciones de negocio personalizadas
│   ├── filters/                       ← BusinessExceptionFilter
│   └── types/                         ← Tipos compartidos (PrismaTransaction, etc.)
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
└── sales/
    ├── sales.module.ts
    ├── order.controller.ts
    ├── order.service.ts               ← Orquestador transaccional
    ├── cash-session.controller.ts
    ├── cash-session.service.ts
    ├── delivery-route.controller.ts
    ├── delivery-route.service.ts
    └── dto/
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

- [ ] Modelo `User` / `Employee` (autenticación, auditoría)
- [ ] Integración con AFIP (IVA, facturación electrónica)
- [ ] Estrategia multi-sucursal (si aplica)
