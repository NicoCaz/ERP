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
producción se genera con:

```bash
npx prisma migrate dev --name descripcion_corta
```
