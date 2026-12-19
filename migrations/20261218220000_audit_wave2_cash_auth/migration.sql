-- Audit wave 2: one OPEN cash session per register, token revocation and list indexes.
-- Idempotent on purpose; no CONCURRENTLY because migrate.mjs runs the file as one multi-statement block.
-- Pre-check in production: the unique index fails if two OPEN sessions already share (channel, cajaNumber):
--   SELECT "channel", "cajaNumber", count(*) FROM "CashSession" WHERE "status" = 'OPEN' GROUP BY 1, 2 HAVING count(*) > 1;
CREATE UNIQUE INDEX IF NOT EXISTS "CashSession_open_channel_caja_key" ON "CashSession" ("channel", "cajaNumber") WHERE "status" = 'OPEN';
ALTER TABLE "User" ADD COLUMN IF NOT EXISTS "tokenVersion" INTEGER NOT NULL DEFAULT 0;
CREATE INDEX IF NOT EXISTS "CashSession_openedAt_idx" ON "CashSession" ("openedAt" DESC);
CREATE INDEX IF NOT EXISTS "CashMovement_createdAt_idx" ON "CashMovement" ("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "DeliveryRoute_date_idx" ON "DeliveryRoute" ("date" DESC);
CREATE INDEX IF NOT EXISTS "Order_orderNumber_idx" ON "Order" ("orderNumber");
