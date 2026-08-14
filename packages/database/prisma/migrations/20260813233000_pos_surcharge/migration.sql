-- Idempotente: en bases que ya venian de `db push` la columna puede existir.
-- AlterTable
ALTER TABLE "Payment" ADD COLUMN IF NOT EXISTS "surcharge" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN IF NOT EXISTS "cardSurchargePercent" DECIMAL(5,2) NOT NULL DEFAULT 0;

