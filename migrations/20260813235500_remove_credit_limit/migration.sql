-- Idempotente: en bases que ya venian de `db push` la columna puede no estar.
-- AlterTable
ALTER TABLE "Client" DROP COLUMN IF EXISTS "creditLimit",
DROP COLUMN IF EXISTS "unlimitedCredit";

