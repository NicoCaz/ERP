# erp-frontend

La aplicación de **Sede de Bebidas OS**: backoffice, Caja Local y Caja
Distribuidora en un solo SvelteKit. No es solo el frontend — acá vive también la
capa de dominio y el acceso a datos.

Arquitectura completa: [`../../ARCHITECTURE.md`](../../ARCHITECTURE.md).
Reglas de código: [`../../.agents/AGENTS.md`](../../.agents/AGENTS.md).

## Estructura

```
src/
  hooks.server.ts      → auth por cookie JWT, ruteo por host, guardas de rol
  lib/
    server/            → capa de dominio (solo servidor: servicios + Drizzle)
    services/          → clientes fetch del browser (solo los usa la caja)
    components/        → UI compartida (ui/ = shadcn-svelte)
    *.js               → lógica pura compartida server+cliente (JSDoc, sin loader)
  routes/
    (app)/             → backoffice        → /
    caja/              → cajas + su API    → /caja, /caja/distribuidora
    api/               → endpoints del backoffice (settings, users)
scripts/               → autochequeos y utilidades one-shot
```

## Levantarlo

Desde la raíz del repo:

```bash
pnpm install
docker compose up -d postgres
cp apps/erp-frontend/.env.example apps/erp-frontend/.env
```

Migrar y sembrar (Prisma **no** lee el `.env` de esta app):

```bash
export DATABASE_URL="postgresql://postgres:password@localhost:5432/erp?schema=public"
pnpm --filter @sede/database exec prisma migrate deploy
SEED_ADMIN_PASSWORD=cambiar pnpm --filter @sede/database exec ts-node \
  --compiler-options '{"module":"commonjs","moduleResolution":"node"}' prisma/seed.ts
```

Arrancar:

```bash
pnpm dev
```

| Superficie | URL |
|---|---|
| Backoffice | http://localhost:5173/ |
| Caja Local | http://localhost:5173/caja |
| Caja Distribuidora | http://localhost:5173/caja/distribuidora |

En dev no hay restricción por host: las tres rutas responden en `localhost`. En
producción cada hostname sirve solo lo suyo (ver `hooks.server.ts`).

El seed crea `marisol` (PROPIETARIO) y `cajero1` (CAJERO_LOCAL), las listas
**Local** y **Mayorista**, el cliente **Consumidor Final** y el producto
**MONTO-AJUSTE** — los dos últimos los necesita el POS para funcionar.

## Scripts

| Comando | Qué hace |
|---|---|
| `pnpm dev` | Servidor de desarrollo |
| `pnpm build` | Build de producción (adapter-node) |
| `pnpm preview` | Previsualizar el build |
| `pnpm check` | `svelte-check` — tipos y a11y |
| `pnpm db:studio` | Drizzle Studio |
| `node scripts/check-pos-invoicing.mjs` | Regla de comprobante y corte del día argentino |
| `node scripts/check-day-report.mjs` | Armado de los CSV de resumen de caja |

> `pnpm check` arrastra 12 errores y 36 warnings preexistentes. El criterio no es
> llegar a cero, es no subir ese número.

## Schema

`src/lib/server/db/schema.ts` es un **espejo tipado** del schema de Prisma: no
crea nada. Todo cambio arranca en `packages/database/prisma/schema.prisma` + una
migración SQL, y recién después se espeja acá. **Nunca** `drizzle-kit push` ni
`drizzle-kit migrate`.

Procedimiento: [`packages/database/prisma/migrations/README.md`](../../packages/database/prisma/migrations/README.md).
