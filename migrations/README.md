# Migraciones

SQL plano, una carpeta `<timestamp>_<nombre>/migration.sql` por cambio. El orden
es el alfabético de las carpetas. No hay ORM de migraciones: se aplican con
`psql`. La app **no migra sola**.

## Aplicar

Base nueva (dev) — corre el historial entero:

```bash
export DATABASE_URL="postgresql://postgres:password@localhost:5432/erp?schema=public"
pnpm db:reset && SEED_ADMIN_PASSWORD=... pnpm db:seed
```

Producción — **solo la migración nueva**, a mano:

```bash
psql "$DATABASE_URL" -v ON_ERROR_STOP=1 -f migrations/<timestamp>_<nombre>/migration.sql
```

No existe tabla de migraciones aplicadas: qué corrió en producción se sabe por
el historial de git y por mirar la base. Es a propósito — un cambio de schema
del ERP se aplica mirando, no en piloto automático.

## Orden de un cambio de schema

La app consulta con **Drizzle**; `db/schema.ts` no crea nada. Si una columna
está ahí y no en una migración aplicada, la query explota en producción.

1. Escribí el `migration.sql` acá
2. Espejalo en `apps/erp-frontend/src/lib/server/db/schema.ts`
3. Aplicalo contra producción
4. Recién ahí, push a `main`

Nunca `drizzle-kit push` ni `drizzle-kit migrate`. `drizzle.config.ts` existe
para `db:studio` e introspección.

## Escribilas idempotentes

`ADD COLUMN IF NOT EXISTS`, `DROP COLUMN IF EXISTS`, `ALTER TYPE ... ADD VALUE IF
NOT EXISTS`, `CREATE TYPE` dentro de un bloque `DO` que ignore el duplicado.
Producción viene de un pasado con `prisma db push`, así que una migración que
asume el estado exacto se rompe. Todas las intermedias ya están escritas así;
`20260720155750_init` es la excepción (crea todo desde cero).

### `updatedAt` necesita DEFAULT

Toda tabla nueva necesita `DEFAULT now()` explícito en `updatedAt`: Drizzle la
omite en el INSERT y espera que la base la complete, o todo INSERT falla con
`null value in column "updatedAt" violates not-null`.
`20260814190000_updated_at_default_now` existe por exactamente eso.

## Historia

Las migraciones nacieron con Prisma. Varios modelos se habían creado con
`prisma db push` (que no deja migración), así que el historial quedó sin
`Settings`, `CashSession`, `Invoice`, `Order.channel` y `Client.ivaCondition`:
en una base limpia la cadena moría. Se arregló insertando
`20260813232000_create_settings` y `20260814130000_sync_cash_invoice_channel`, y
haciendo idempotentes las intermedias. Prisma salió del repo cuando quedó claro
que solo servía para correr estos mismos archivos.
