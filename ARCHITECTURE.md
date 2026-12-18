# Sede de Bebidas OS — Arquitectura del Sistema

## Visión General

Sistema ERP para distribuidora de bebidas y hielo en Argentina.
Opera dos canales: **B2B** (distribución mayorista con cuentas corrientes, hojas de ruta y listas de precios diferenciadas) y **Local** (venta minorista en mostrador con POS rápido).

Tres superficies de usuario, **servidas por una sola aplicación**:
- **Admin / Backoffice** (`/`) — gestión completa (catálogo, inventario, clientes, logística, gastos, reportes)
- **Caja Local (POS)** (`/caja`) — venta rápida minorista estilo cobrando.app
- **Caja Distribuidora** (`/caja/distribuidora`) — venta mayorista con sesión de caja y cuenta corriente

Facturación electrónica ante **ARCA** (ex-AFIP): Factura C para monotributista.
**Hoy corre mockeada** — ver [Facturación ARCA](#facturación-arca) más abajo.

---

## Stack Tecnológico

| Capa | Tecnología |
|------|-----------|
| App (UI + API + lógica) | **SvelteKit 2 · Svelte 5 runes · TypeScript** (`apps/erp-frontend`) |
| Estilos / UI | Tailwind CSS 4 (solo plugin de Vite) + shadcn-svelte |
| Acceso a datos en runtime | **Drizzle ORM** sobre `postgres-js` |
| Base de datos | PostgreSQL |
| Migraciones + seed | SQL plano en `migrations/` + `scripts/seed.mjs`, aplicados con `psql`/node |
| Deploy | Docker, `@sveltejs/adapter-node` |
| Monorepo | pnpm workspaces (una sola app) |

> **Una sola app.** No hay backend NestJS ni una app de POS separada: todo
> (backoffice y cajas) vive en `apps/erp-frontend` y se separa por ruta y por rol.
> El workspace pnpm se conserva por `apps/*`; las migraciones son SQL suelto en
> `migrations/`, sin package propio.

### Quién es dueño del schema

| | `migrations/` | Drizzle (`apps/erp-frontend/src/lib/server/db`) |
|---|---|---|
| Rol | Define lo que existe en la base | **Todas** las consultas de la app |
| Formato | SQL plano, una carpeta por cambio | `db/schema.ts` espeja esas tablas para tipar las queries |
| Se ejecuta | A mano con `psql`, antes de deployar | En cada request |

Las dos definiciones **tienen que moverse juntas**. `db/schema.ts` no crea nada:
si una columna está ahí pero no en una migración aplicada, la query explota en
producción. Ver [Cambios de schema](#cambios-de-schema).

---

## Estructura del Monorepo

```
apps/
  erp-frontend/           → LA app: backoffice + Caja Local + Caja Distribuidora
    src/
      hooks.server.ts     → auth por cookie JWT, ruteo por host, guardas de rol
      lib/
        server/           → capa de dominio (solo servidor)
        services/         → clientes fetch del browser (solo los usa la caja)
        components/       → UI compartida (`ui/` = shadcn-svelte)
        *.js / *.ts       → helpers puros, compartidos server+cliente
      routes/
        (app)/            → backoffice
        caja/             → Caja Local + Caja Distribuidora + su API
        api/              → endpoints del backoffice (settings, users)
    scripts/              → seed, utilidades y autochequeos sin framework
migrations/               → SQL plano, una carpeta por cambio de schema
docs/
  specs/                  → specs funcionales por dominio
  features/               → notas de features y trabajo pendiente
  manual-uso.html/.pdf    → manual para el usuario final
```

---

## Superficies y Roles

Una sola app, tres superficies. `src/hooks.server.ts` decide qué se sirve:

| Superficie | Ruta | Roles permitidos |
|-----------|------|-----------------|
| Admin / Backoffice | `/` | `PROPIETARIO`, `ADMIN` |
| Caja Local (POS) | `/caja` | `PROPIETARIO`, `ADMIN`, `CAJERO_LOCAL` |
| Caja Distribuidora | `/caja/distribuidora` | `PROPIETARIO`, `ADMIN`, `CAJERO_DISTRIBUIDORA` |

### Ruteo por host

Un mismo deploy responde a dos hostnames:

| Host | Sirve | Todo lo demás |
|------|-------|---------------|
| `caja.sededebebidas.com.ar` | solo `/caja/*` (`/` redirige a `/caja`) | 404 |
| `admin.sededebebidas.com.ar` | todo menos `/caja/*` | 404 |
| Cualquier otro (dev, preview) | todo, sin restricción de host | — |

Por eso el Dockerfile no fija `ORIGIN`: usa `PROTOCOL_HEADER` / `HOST_HEADER`
para que adapter-node derive el origen de los headers de Traefik.

### Roles

```
PROPIETARIO          → Acceso total a las tres superficies
ADMIN                → Acceso total
CAJERO_LOCAL         → Solo caja local (si entra a otra ruta, lo redirige a /caja)
CAJERO_DISTRIBUIDORA → Solo caja distribuidora
```

Auth: usuario + password (bcrypt) → JWT firmado guardado en una cookie httpOnly
`jwt`. `hooks.server.ts` la verifica en cada request, **relee el usuario en la base**
(desactivado = afuera en el próximo request; el rol vale el de la base, no el del
token) y llena `locals.user`.
No hay Bearer tokens: el `fetch` de la caja es same-origin y la cookie viaja sola.
El JWT **nunca** va en `data` de un `load` (dejaría de ser httpOnly en la práctica).

Spec detallado: [`docs/specs/feature-surfaces.md`](docs/specs/feature-surfaces.md)

---

## Cómo se habla con el servidor

Hay **dos** mecanismos, y no son intercambiables:

| Superficie | Mecanismo | Por qué |
|-----------|-----------|---------|
| Backoffice (`(app)/`) | `+page.server.ts` — `load` para leer, form actions para escribir. Llama a los servicios **directo**, sin HTTP | Es el default de SvelteKit: menos capas, tipado de punta a punta |
| Cajas (`caja/`) | `fetch` del browser contra `/caja/api/*`, vía `src/lib/services/*.service.ts` (abrir caja es una form action) | El POS es una SPA: agrega al carrito, busca y cobra sin recargar la página |

Endpoints HTTP que **sí** existen:

```
/catalogo/productos/sku-lookup               GET   (chequeo de SKU duplicado en vivo)
/api/chat                                    POST  (asistente IA, stream)
/api/voice/speak                             POST  (TTS del asistente)
/api/inventory/scan-receipt                  POST  (lectura de factura con IA)
/api/inventory/purchases                     POST  (confirma la compra escaneada)
/api/catalog/products/quick-create           POST  (alta rápida desde compras)
/caja/api/pos/products                       GET
/caja/api/pos/sales                          POST
/caja/api/pos/day-report                     GET   (CSV del día)
/caja/api/orders                             POST  (venta de caja distribuidora)
/caja/api/orders/products/search             GET
/caja/api/cash-sessions/close                POST
/caja/api/cash-sessions/summary              GET   (incluye los movimientos)
/caja/api/cash-sessions/movements            POST
/caja/api/cash-sessions/movements/[id]/cancel POST
```

Todo lo demás del backoffice **no tiene endpoint HTTP**: se resuelve dentro del
`load` o la action de su página.

---

## Capa de Dominio (`src/lib/server/`)

Cada archivo exporta un objeto `<algo>Service` y sus errores de negocio. Reemplaza
a los módulos NestJS del diseño original — mismas fronteras, sin la ceremonia de DI.

| Archivo | Exporta | Rol | Spec |
|---|---|---|---|
| `catalog.ts` | `catalogService`, `BusinessError` | Productos, categorías, listas de precios. **Define `BusinessError`, la clase base de errores de todos los demás** | [catalog](docs/specs/feature-catalog.md) |
| `clients.ts` | `clientService` | ABM de clientes B2B | [client](docs/specs/feature-client.md) |
| `ledger.ts` | `ledgerService` | Cuenta corriente. **Único que escribe `AccountTransaction`** | [client](docs/specs/feature-client.md) |
| `inventory.ts` | `inventoryService` | Stock, WAC, compras, producción, ajustes. **Único que toca `Inventory`** | [inventory](docs/specs/feature-inventory.md) |
| `orders.ts` | `orderService` | Pedidos B2B. Orquesta stock + ledger + pagos | [sales](docs/specs/feature-sales.md) |
| `pos.ts` | `posService` | Venta de mostrador, búsqueda POS, resumen diario | [pos](docs/specs/feature-pos.md) |
| `cash-session.ts` | `cashSessionService` | Apertura/cierre de caja, retiros y pagos desde caja | [pos](docs/specs/feature-pos.md) |
| `offers.ts` | `offersService` | Ofertas por cantidad y combos | [combos](docs/specs/feature-combos-peso.md) |
| `logistics.ts` | `driverService`, `deliveryRouteService` | Repartidores y hojas de ruta | [sales](docs/specs/feature-sales.md) |
| `expenses.ts` | `expenseService` | Gastos operativos | [sales](docs/specs/feature-sales.md) |
| `arca.ts` | `arcaService` | Factura C ante ARCA (port/adapter) | [arca](docs/specs/feature-arca.md) |
| `reports.ts` | `reportsService` | Solo lectura. No muta nada | [reports](docs/specs/feature-reports.md) |
| `auth.ts` | `login`, `signToken`, `verifyToken` | JWT + bcrypt | [auth](docs/specs/feature-auth.md) |
| `users.ts` | `usersService` | ABM de usuarios (admin) | [auth](docs/specs/feature-auth.md) |
| `settings.ts` | `settingsService` | Config del negocio y del ticket | — |
| `env.ts` | `env` | Validación de variables de entorno con Zod, al primer acceso | — |
| `db/index.ts` | `db`, `schema` | Cliente Drizzle (singleton perezoso) | — |
| `db/schema.ts` | tablas + relaciones | Espejo tipado de lo que crean las migraciones | — |

### Reglas de dependencia

- `orders.ts` usa `inventory` + `ledger` + `arca`.
- `pos.ts` usa `inventory` + `arca`.
- `reports.ts` es **solo lectura**: no importa servicios, va directo a `db`.
- Nadie importa `orders.ts`, `pos.ts` ni `reports.ts`.
- `catalog.ts` es la raíz: define `BusinessError` y no depende de ningún servicio.

```mermaid
graph TD
    Orders["orders.ts<br/>(B2B)"]
    Pos["pos.ts<br/>(mostrador)"]
    Arca["arca.ts<br/>(Factura C)"]
    Inventory["inventory.ts<br/>(stock + WAC)"]
    Ledger["ledger.ts<br/>(cuenta corriente)"]
    Catalog["catalog.ts<br/>(catálogo + BusinessError)"]
    Reports["reports.ts<br/>(solo lectura)"]
    CashSession["cash-session.ts<br/>(caja)"]
    DB["db<br/>(Drizzle)"]

    Orders --> Inventory
    Orders --> Ledger
    Orders --> Arca
    Pos --> Inventory
    Pos --> Arca
    Orders --> DB
    Pos --> DB
    Arca --> DB
    Inventory --> DB
    Ledger --> DB
    Catalog --> DB
    CashSession --> DB
    Reports -->|solo lectura| DB
```

### Errores de negocio

`BusinessError` (en `catalog.ts`) lleva `message`, `status` HTTP y un `code`
estable. Las páginas y endpoints la traducen al borde:

```ts
try {
  ...
} catch (err) {
  if (err instanceof BusinessError) error(err.status, err.message);
  throw err;
}
```

Nunca se devuelve un 500 genérico por una regla de negocio.

---

## Patrón Transaccional

Crear un pedido B2B o una venta POS toca varias tablas de forma atómica.

### Pedido B2B (`orderService.createOrder`)
```
┌─────────────────────────────────────────────────────────┐
│                  db.transaction(async (tx) => {          │
│  1. Resolver precios (cascada de PriceTier)              │
│  2. Crear Order + OrderItems                             │
│  3. inventoryService.decrementStock(tx, items)           │
│  4. Crear Payments                                       │
│  5. Si el pago es ACCOUNT → ledgerService.charge(tx)     │
│  ROLLBACK automático si cualquier paso falla             │
│  })                                                      │
└─────────────────────────────────────────────────────────┘
   6. (fuera de la tx) Si shouldEmitInvoice(payments, emitInvoice) → arcaService.emitFacturaC
```

### Venta POS (`posService.createSale`)
```
┌─────────────────────────────────────────────────────────┐
│                  db.transaction(async (tx) => {          │
│  1. Verificar CashSession abierta (canal LOCAL)          │
│  2. Resolver Consumidor Final + PriceTier default        │
│  3. Resolver precios y avgCost de cada item              │
│  4. Crear Order (channel=LOCAL, status=CONFIRMED)        │
│  5. inventoryService.decrementStock(tx, items)           │
│  6. Validar sum(payments) === total y crear Payments     │
│     (recargo de tarjeta calculado por venta)             │
│  ROLLBACK automático si cualquier paso falla             │
│  })                                                      │
└─────────────────────────────────────────────────────────┘
   7. (fuera de la tx) Si corresponde → arcaService.emitFacturaC
```

**Dos reglas obligatorias:**

1. `inventoryService` y `ledgerService` reciben el `tx` como **primer
   parámetro**. Nunca usan el `db` global dentro de una transacción.
2. **La llamada a ARCA queda fuera de la transacción.** Es I/O contra un tercero:
   adentro tendría la transacción abierta durante todo el round-trip, y un
   timeout haría rollback de una venta ya cobrada con la mercadería entregada.
   Afuera, si ARCA falla queda una `Invoice` en `ERROR` y la venta sobrevive.

---

## Facturación ARCA

Port/adapter en `src/lib/server/arca.ts`. `getArcaPort()` elige según el entorno:

| Condición | Adapter | `Invoice.isMock` |
|---|---|---|
| `ARCA_CERT_PATH` **y** `ARCA_KEY_PATH` presentes | `arcaSoapAdapter` | `false` |
| Cualquier otro caso (**hoy**) | `arcaFakeAdapter` | `true` |

**Estado actual: mockeado.** No hay delegación de claves, así que corre el fake y
los CAE son ficticios. `arcaSoapAdapter` está declarado pero **sin implementar**:
tira un error a propósito. Falta WSAA + WSFEv1 con firma CMS.

`Invoice.isMock` tiene **default `true`** justamente para eso: si algún día se
inserta un comprobante sin declarar origen, se asume simulado y no real. El
ticket impreso y el resumen detallado avisan cuando el comprobante es simulado.

Cuándo se factura — **una sola regla** para caja local, caja distribuidora y
pedidos del backoffice (`invoiceMode` / `shouldEmitInvoice` en `src/lib/pos-invoicing.js`,
la aplica el **servidor**, no el navegador):

| Cobro | Comprobante |
|---|---|
| Tarjeta o QR (aunque sea un tramo de un mixto) | **siempre**, sin opción |
| Efectivo puro | lo decide el operador (`emitInvoice`) |
| Transferencia o cuenta corriente (sin tarjeta/QR) | **nunca**, aunque se pida |

Un pedido ya cargado se puede facturar después con **Facturar** en
`/ventas/pedidos/[id]` (misma regla; reintenta si la factura quedó en `ERROR`).

Detalle y pasos para pasar a real: [`docs/features/facturacion-caja-local.md`](docs/features/facturacion-caja-local.md).

---

## Decisiones de Diseño

| Decisión | Resolución | Justificación |
|----------|-----------|---------------|
| Una sola app | Backoffice y cajas en `apps/erp-frontend`, separadas por ruta, rol y host | El backend NestJS y la app POS aparte se descartaron: un solo negocio, un solo deploy, cero contratos de API que mantener |
| ORM en runtime | Drizzle | Consultas tipadas sin generación de cliente ni engine binario |
| Migraciones | SQL plano aplicado con `psql` | Prisma solo corría estos mismos archivos: 6 dependencias y ~120 MB de `node_modules` para un `psql -f` |
| Solo unidades | Cada SKU = una unidad de stock. Sin BOM | El negocio vende unidades |
| Ofertas | `Offer` + `OfferItem`: precio total fijo cuando el carrito cumple las cantidades. Las aplica el cajero a mano | Cubre combos y descuento por cantidad sin tocar el stock ni inventar packs |
| Venta por peso | **No implementada.** `OfferItem.quantity` y `OrderItem.quantity` son enteros | Requiere cantidad decimal en toda la cadena; ver `feature-combos-peso.md` |
| Envases retornables | **No se modelan** | Decidido 2026-07: si aparecen, se agregan como producto |
| Producción de hielo | `inventoryService.productionStock` — ingreso por batch con `unitCost`, sin BOM | El costo se carga por batch y alimenta el WAC |
| Costo de mercadería | Promedio ponderado (WAC) en `Inventory.avgCost`, recalculado en cada compra. Congelado en `OrderItem.unitCost` | Margen real por venta sin trackear lotes |
| Descuentos visibles | `OrderItem.listPrice` se congela siempre, además del `unitPrice` cobrado | Analizar cuánto se regala y a quién |
| Gastos operativos | `Expense` plano con categorías | Ganancia real = ventas − COGS − gastos |
| Pagos desde caja | `CashMovement` (retiro / proveedor / sueldo). Proveedor y sueldo crean además un `Expense` | El retiro solo mueve efectivo; los otros dos sí son gasto |
| Empleados que cobran de caja | Tabla `CashEmployee` administrable desde `/gastos/empleados` | Permite sumar personal a prueba, renombrar y desactivar sin perder historial |
| Repartidores | `Driver` mínima (nombre, teléfono), sin login | Reportes por repartidor sin texto libre |
| Listas de precios | **Local** (default, POS) y **Mayorista** (B2B). El ABM permite crear más, pero el negocio usa dos | Simplifica gestión |
| Fotos de productos | `Product.imageUrl` (URL). Sin upload | Sin servidor de archivos |
| SKU opcional | `Product.sku` es nullable y único | Las líneas agrupadoras no tienen EAN propio |
| Montos sueltos | Producto `MONTO-AJUSTE` (`isStockManaged=false`) | Cobrar importes libres sin tocar stock |
| Recargo de tarjeta | Porcentaje **por venta**, cargado en el cobro. Se guarda en `Payment.surcharge` | Cambia por promoción y por tarjeta; un valor global en Settings mentía |
| Configuración | `Settings`: nombre, dirección, teléfono, pie de ticket, WhatsApp | Ticket imprimible |
| Cuentas corrientes | Ledger `AccountTransaction` con balance corrido | Saldo O(1) |
| Claves primarias | UUID v4 vía `gen_random_uuid()` | IDs estables |
| Soft deletes | `isActive` en catálogo; `status=CANCELLED` en pedidos, gastos y movimientos | Nunca DELETE físico en datos transaccionales |
| Dinero | `numeric(12,2)` en ARS. Sin multi-moneda | En el ledger, `amount` va **con signo** (los pagos y notas de crédito se guardan negativos) y `balance` es el saldo corrido |
| Optimistic locking | Campo `version` en `Inventory` | Previene sobreventa y WAC corrupto |
| POS como Order | La venta POS es un `Order` con `channel=LOCAL` | Reusa inventario, reportes y auditoría |
| Zona horaria | La base guarda timestamps **naive en UTC** (el contenedor no fija `TZ`). Los cortes por día se hacen a UTC−3 fijo | Argentina no usa DST desde 2009. Un corte en UTC mandaría las ventas de la noche al día siguiente |

---

## Cambios de Schema

Dos reglas que no se negocian:

> **La app no migra sola.** La migración se aplica contra producción **antes** de
> pushear a `main`.
>
> **Nunca** `drizzle-kit push` ni `drizzle-kit migrate`. `drizzle.config.ts` existe
> para `db:studio` e introspección. Drizzle no es dueño del schema.

El procedimiento completo (los 5 pasos, la idempotencia y la trampa del
`updatedAt` sin default) vive en **un solo lugar**:
[`migrations/README.md`](migrations/README.md).

---

## Desarrollo

```bash
pnpm install

# La app lee su .env desde apps/erp-frontend/ (raíz de Vite)
cp apps/erp-frontend/.env.example apps/erp-frontend/.env

# psql y el seed leen DATABASE_URL del entorno, no de ese .env
export DATABASE_URL="postgresql://postgres:password@localhost:5432/erp?schema=public"
pnpm db:reset                                          # aplica migrations/ en orden
SEED_ADMIN_PASSWORD=cambiar pnpm db:seed

pnpm dev                                               # http://localhost:5173
```

> `apps/erp-frontend/.env` lo carga Vite para la app; `psql` y el seed necesitan
> `DATABASE_URL` exportada en el entorno. Es la trampa más común al levantar el
> proyecto por primera vez.

El seed crea: usuario `marisol` (PROPIETARIO) y `cajero1` (CAJERO_LOCAL), las
listas **Local** y **Mayorista**, el cliente **Consumidor Final** (CUIT
`00000000000`, lo necesita el POS) y el producto **MONTO-AJUSTE**.

### Variables de entorno

| Variable | Obligatoria | Para qué |
|---|---|---|
| `DATABASE_URL` | sí | Postgres |
| `JWT_SECRET` | sí (≥16 chars) | Firma de la cookie de sesión |
| `JWT_EXPIRES_IN` | no (`12h`) | Vida del token |
| `ARCA_ENV` | no (`homologacion`) | `homologacion` \| `produccion` |
| `ARCA_CUIT` | no | CUIT del emisor |
| `ARCA_PUNTO_DE_VENTA` | no (`1`) | Punto de venta |
| `ARCA_CERT_PATH` / `ARCA_KEY_PATH` | no | **Si faltan, ARCA corre mockeada** |
| `SEED_ADMIN_PASSWORD` | solo para el seed | Password del usuario `marisol` |

Se validan con Zod en `src/lib/server/env.ts` al primer acceso: si falta algo
obligatorio, la app no arranca.

### Comandos

| Comando | Dónde | Qué hace |
|---|---|---|
| `pnpm dev` | raíz | Levanta la app |
| `pnpm build` | raíz | Build de producción |
| `pnpm check` | raíz | `svelte-check` (tipos + a11y) |
| `pnpm db:reset` | raíz | Aplica `migrations/` en orden (base nueva) |
| `pnpm db:seed` | raíz | Seed idempotente (necesita `SEED_ADMIN_PASSWORD`) |
| `pnpm db:studio` | `apps/erp-frontend` | Drizzle Studio (solo lectura recomendada) |
| `node scripts/check-pos-invoicing.mjs` | `apps/erp-frontend` | Regla de comprobante y corte del día |
| `node scripts/check-day-report.mjs` | `apps/erp-frontend` | Armado de los CSV de caja |

No hay framework de tests. Los autochequeos son scripts sueltos con
`node:assert`, sin dependencias — se corren a mano.

---

## Estado de Features

| Feature | Estado |
|---|---|
| Auth JWT + 4 roles + ABM de usuarios | ✅ |
| Catálogo, categorías, dos listas de precios | ✅ |
| Inventario: WAC, compras, producción, ajustes, valorizado | ✅ |
| Clientes B2B + cuenta corriente | ✅ |
| Pedidos B2B + hojas de ruta + repartidores | ✅ |
| Caja Local (POS) + sesiones + retiros/pagos | ✅ |
| Caja Distribuidora | ✅ |
| Ofertas (cantidad y combos) | ✅ |
| Gastos operativos + pagos a empleados | ✅ |
| Reportes + export CSV | ✅ |
| Resúmenes diarios de caja (todas / detallado) | ✅ |
| **Facturación ARCA** | ⚠️ **Mockeada** — falta el adapter SOAP real y la delegación de claves |
| Reintento de comprobante en `ERROR` desde el backoffice | ❌ Hoy se hace por base |
| Catálogo público + pedidos por WhatsApp | ❌ Specced, no implementado |
| Venta por peso (cantidad decimal) | ❌ Specced, no implementado |
| Multi-sucursal | ❌ Sin definir |
| Factura A/B (Responsable Inscripto) | ❌ Fuera de alcance |
