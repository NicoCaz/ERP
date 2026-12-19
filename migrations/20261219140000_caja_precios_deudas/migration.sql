-- Caja local: recargos por unidad, cobros de deuda en sesion de caja y productos variables sin stock.
-- Idempotent on purpose; no CONCURRENTLY because migrate.mjs runs the file as one multi-statement block.

-- 1. OrderItem: recargo por unidad, motivo y operador que modifico el precio.
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "unitSurcharge" NUMERIC(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "surchargeReason" TEXT;
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "priceChangedById" UUID;
DO $$ BEGIN
  ALTER TABLE "OrderItem"
    ADD CONSTRAINT "OrderItem_priceChangedById_fkey"
    FOREIGN KEY ("priceChangedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- 2. AccountTransaction: vinculo opcional con sesion de caja, operador y clave de idempotencia.
ALTER TABLE "AccountTransaction" ADD COLUMN IF NOT EXISTS "cashSessionId" UUID;
ALTER TABLE "AccountTransaction" ADD COLUMN IF NOT EXISTS "userId" UUID;
ALTER TABLE "AccountTransaction" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;
DO $$ BEGIN
  ALTER TABLE "AccountTransaction"
    ADD CONSTRAINT "AccountTransaction_cashSessionId_fkey"
    FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
DO $$ BEGIN
  ALTER TABLE "AccountTransaction"
    ADD CONSTRAINT "AccountTransaction_userId_fkey"
    FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

CREATE UNIQUE INDEX IF NOT EXISTS "AccountTransaction_clientRequestId_key"
  ON "AccountTransaction"("clientRequestId") WHERE "clientRequestId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "AccountTransaction_cashSessionId_idx"
  ON "AccountTransaction"("cashSessionId") WHERE "cashSessionId" IS NOT NULL;

-- 3. Productos estables sin stock para porciones variables (sin tocar productos existentes).
INSERT INTO "Category" ("id", "name", "isActive")
VALUES ('00000000-0000-0000-0000-000000000001'::uuid, 'Sistema', false)
ON CONFLICT ("id") DO NOTHING;

INSERT INTO "Product" ("sku", "name", "categoryId", "unitLabel", "isStockManaged", "isActive")
VALUES
  ('QUESO-SUELTO', 'Queso', '00000000-0000-0000-0000-000000000001'::uuid, 'porcion', false, true),
  ('SALAME-SUELTO', 'Salame', '00000000-0000-0000-0000-000000000001'::uuid, 'porcion', false, true)
ON CONFLICT ("sku") DO NOTHING;
