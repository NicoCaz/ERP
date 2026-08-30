# Sede de Bebidas OS — Reglas del Proyecto

Antes de proponer cambios, leer [`ARCHITECTURE.md`](../ARCHITECTURE.md). Este
archivo son las reglas; la arquitectura está allá.

## Arquitectura en una línea

**Una sola app SvelteKit** (`apps/erp-frontend`) que sirve el backoffice y las dos
cajas, con **Drizzle** para consultar y **Prisma** solo para migraciones y seed.

```
apps/
  erp-frontend/    → LA app (backoffice + Caja Local + Caja Distribuidora)
packages/
  database/        → schema Prisma, migraciones SQL, seed (@sede/database)
```

> No hay backend NestJS ni app `pos-frontend`. Si un doc, un script o un comentario
> los menciona, está desactualizado — arreglalo en vez de seguirlo.

## Stack

- **App:** SvelteKit 2, Svelte 5 (runes), TypeScript strict, Tailwind 4, shadcn-svelte.
- **Datos en runtime:** Drizzle ORM (`postgres-js`). Schema espejo en `src/lib/server/db/schema.ts`.
- **Migraciones:** Prisma. `packages/database/prisma/schema.prisma` es la fuente de verdad del modelo.
- **Monorepo:** pnpm workspaces + Turborepo.

---

## Reglas de comportamiento del agente

- **Cero charla innecesaria:** respondé con el código o la explicación técnica.
- **Estado guiado por Markdown:** si hay `ARCHITECTURE.md`, `docs/specs/*.md` o un
  `.md` en `docs/features/`, leelo antes de cambiar ese dominio y actualizalo con el cambio.
- **Pensá antes de codear:** para tareas complejas, plan paso a paso primero.
- **Evitá refactors ocultos:** modificá estrictamente lo pedido. No reformatees
  código adyacente salvo que sea necesario para que compile.
- Antes de crear un archivo, verificá si ya existe uno equivalente.
- **No crear carpetas nuevas** para código nuevo: usá la estructura existente
  (`src/lib/server/*`, `src/lib/components/*`, `src/routes/*`). Una carpeta nueva
  solo si el usuario la pide.
- Al tocar el schema, **siempre** avisar que hay que correr la migración, y en qué orden.
- Dependencias nuevas: `pnpm add <dep> --filter erp-frontend`. En la raíz solo
  herramientas globales (turbo, prettier, typescript).
- Comentarios y documentación **en español**, salvo nombres de código.

---

## Reglas de código

### TypeScript

- `strict: true`. Prohibido `any`: usar `unknown` + type guards.
- `const` sobre `let`. Nunca `var`.
- Variables y funciones **camelCase**; tipos y clases **PascalCase**;
  archivos **kebab-case**; constantes globales **UPPER_SNAKE_CASE**.
- `type` para props de componentes Svelte; `interface` para formas de datos internas.

### Capa de dominio (`src/lib/server/`)

Un archivo por dominio, que exporta un objeto `<algo>Service` con métodos async.
Es el reemplazo de los módulos NestJS del diseño original.

- **Solo servidor.** `src/lib/server/` nunca se importa desde un componente ni
  desde `src/lib/services/`. SvelteKit falla el build si pasa, y está bien.
- **Errores de negocio:** lanzar `BusinessError` (definida en `catalog.ts`) con
  `message`, `status` y un `code` estable. Nunca un 500 genérico por una regla de
  negocio. Declararlos como factories arriba del archivo:
  ```ts
  export const InsufficientStockError = (id: string) =>
    new BusinessError(`Sin stock para ${id}`, 409, 'INSUFFICIENT_STOCK');
  ```
- **Transacciones:** `db.transaction(async (tx) => ...)`. Todo servicio que se
  llame desde adentro recibe el `tx` como **primer parámetro** y nunca usa el `db`
  global. Es obligatorio en `inventoryService` y `ledgerService`.
- **I/O contra terceros fuera de la transacción.** La llamada a ARCA va después
  del commit: adentro, un timeout haría rollback de una venta ya cobrada.
- **Fronteras:** solo `inventory.ts` toca `Inventory`; solo `ledger.ts` escribe
  `AccountTransaction`; `reports.ts` es solo lectura. Nadie importa `orders.ts`,
  `pos.ts` ni `reports.ts`.
- **Validar lo que viene del navegador.** Un body de `/caja/api/*` es input no
  confiable: validar enums y montos antes de insertar, no delegarlo al constraint
  de Postgres.
- **Las reglas de negocio se deciden en el servidor.** Si el cliente manda un flag
  que decide algo con consecuencias (facturar, precio, descuento), el servidor
  revalida la condición. Ejemplo vivo: `shouldEmitInvoice()`.

### Frontend (SvelteKit + Svelte 5)

- **Runes obligatorio:** `$state`, `$derived`, `$props`, `$effect`. Prohibido
  `export let` y los stores legacy.
- **Backoffice:** `+page.server.ts` — `load` para leer y form actions para
  escribir, llamando a los servicios **directo**. No inventar endpoints HTTP para
  algo que resuelve una action.
- **Cajas:** son SPA. Van por `fetch` a `/caja/api/*`, siempre a través de
  `src/lib/services/*.service.ts`. No hacer `fetch` suelto desde un componente.
- **UI:** Tailwind 4 + los primitivos de `src/lib/components/ui/` (shadcn-svelte).
  No inventar un componente si ya existe. Sin `tailwind.config.ts` — Tailwind 4 es
  solo plugin de Vite.
- Estados de carga, vacío y error en toda UI que pide datos. Labels, teclado y
  ARIA en lo interactivo.
- El POS se usa con teclado y escáner: los atajos (F1–F8) y el foco en el buscador
  no son adorno.

### Base de datos

- **Nomenclatura existente:** tablas en `PascalCase` singular (`Product`, `Order`),
  columnas en `camelCase`. Viene de Prisma; respetarla.
- Dinero: `Decimal(12,2)` en Prisma / `numeric(12,2)` en Drizzle. **Nunca** float.
- Toda tabla transaccional lleva `createdAt` y `updatedAt`.
- **Soft delete:** `isActive` en catálogo, `status = 'CANCELLED'` en pedidos,
  gastos y movimientos. Nunca DELETE físico de datos transaccionales.
- Relaciones explícitas, tanto en `schema.prisma` como en las `relations()` de Drizzle.

#### Cambios de schema

**La app no migra sola:** la migración se aplica contra producción **antes** del
push a `main`. Y nunca `drizzle-kit push` / `drizzle-kit migrate` — Drizzle no es
dueño del schema.

Procedimiento completo, idempotencia y la trampa del `updatedAt`:
[`packages/database/prisma/migrations/README.md`](../packages/database/prisma/migrations/README.md).
**Leerlo antes de tocar el schema.**

### Zona horaria

La base guarda timestamps **naive en UTC** (el contenedor no fija `TZ`). Todo
corte por día calendario se hace a **UTC−3 fijo** (Argentina no usa DST desde
2009) con los helpers de `src/lib/pos-invoicing.js`. Un corte en UTC manda las
ventas de la noche al día siguiente.

### Tests

No hay framework de tests, y no hay que agregar uno sin pedirlo. La lógica no
trivial (una regla de negocio, un parser, un cálculo de plata) deja **un
autochequeo runnable** en `apps/erp-frontend/scripts/check-*.mjs`: `node:assert`,
cero dependencias. Para que sean ejecutables sin loader, la lógica pura vive en
`.js` con tipos JSDoc (`checkJs` está activo, tipa igual que `.ts`).

```bash
node scripts/check-pos-invoicing.mjs
node scripts/check-day-report.mjs
```

### Antes de dar algo por terminado

```bash
pnpm --filter erp-frontend check    # svelte-check
```

`svelte-check` arrastra **12 errores y 36 warnings preexistentes** en archivos del
backoffice. El criterio no es "cero": es **no subir ese número**. Si sube, es tuyo.

---

## Comandos

| Comando | Descripción |
|---------|-------------|
| `pnpm dev` | Levanta la app en `http://localhost:5173` |
| `pnpm build` | Build de producción |
| `pnpm --filter erp-frontend check` | `svelte-check` (tipos + a11y) |
| `pnpm --filter erp-frontend db:studio` | Drizzle Studio |
| `pnpm format` | Prettier |
