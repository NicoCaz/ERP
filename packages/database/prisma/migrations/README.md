# Migraciones

## Estado

`prisma migrate deploy` corre limpio de punta a punta, y `migrate diff` contra
`schema.prisma` no detecta drift. Verificado en tres escenarios: base vacía,
base creada con `db push`, y base con las migraciones viejas + `db push` encima
(el estado en el que estaba producción).

## Qué estaba roto

Varios modelos se habían creado con `prisma db push`, que aplica los cambios
directo a la base **sin dejar migración**. El historial quedó sin `Settings`,
`CashSession` e `Invoice`, sin `Order.channel` / `Order.cashSessionId` y sin
`Client.ivaCondition`, entre otros. Como consecuencia
`20260813233000_pos_surcharge` hacía `ALTER TABLE "Settings"` sobre una tabla
que no existía y toda la cadena moría ahí: en una base limpia no se podía
levantar el proyecto.

## Qué se hizo

- `20260813232000_create_settings` (nueva, insertada antes de `pos_surcharge`):
  crea `Settings` sin `cardSurchargePercent`, que es lo que agrega `pos_surcharge`.
- `20260814130000_sync_cash_invoice_channel` (nueva, al final): alcanza el
  historial al schema — `CashSession`, `Invoice`, sus enums e índices, el canal
  de venta en `Order`, `Client.ivaCondition` y demás. Generada con
  `prisma migrate diff`, no a mano.
- Las migraciones intermedias se hicieron **idempotentes**
  (`ADD COLUMN IF NOT EXISTS`, `DROP COLUMN IF EXISTS`, `CREATE TYPE` dentro de
  un bloque `DO` que ignora el duplicado). Sin esto, en una base que ya venía de
  `db push` fallaban al intentar borrar una columna que ya no estaba.

## Regla para no volver a romperlo

`db push` solo contra una base descartable. Todo cambio de schema que vaya a
producción deja una migración en este directorio.

Con una base de desarrollo a mano, generala:

```bash
export DATABASE_URL="postgresql://postgres:password@localhost:5432/erp?schema=public"
pnpm --filter @sede/database exec prisma migrate dev --name descripcion_corta
```

Sin base de desarrollo, escribí el `migration.sql` a mano en una carpeta
`<timestamp>_<nombre>/`. En los dos casos, **idempotente**: `ADD COLUMN IF NOT
EXISTS`, `ALTER TYPE ... ADD VALUE IF NOT EXISTS`, `CREATE TYPE` dentro de un
bloque `DO`. Producción viene de un pasado con `db push`, así que una migración
que asume el estado exacto se rompe.

## Orden de un cambio de schema

La app corre sobre **Drizzle**, no sobre Prisma: Prisma solo es dueño de las
migraciones y del seed. Los dos schemas tienen que moverse juntos.

1. `packages/database/prisma/schema.prisma`
2. La migración SQL acá
3. Espejarlo en `apps/erp-frontend/src/lib/server/db/schema.ts`
4. Aplicar contra producción (`prisma migrate deploy`)
5. Recién ahí, push a `main` — **la app no migra sola**

Nunca `drizzle-kit push` ni `drizzle-kit migrate`. `drizzle.config.ts` existe para
`db:studio` e introspección.

### `updatedAt` necesita DEFAULT

Prisma resuelve `@updatedAt` del lado del cliente y genera la columna **sin
default**; Drizzle la omite en el INSERT y espera que la base la complete. Toda
tabla nueva necesita `DEFAULT now()` explícito en `updatedAt` o todo INSERT de la
app falla con `null value in column "updatedAt" violates not-null`.
`20260814190000_updated_at_default_now` existe por exactamente eso — y
`migrate diff` **no** lo detecta.
