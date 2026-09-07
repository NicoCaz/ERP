-- Idempotente: en bases que ya venian de `db push` la tabla puede no existir.

-- DropForeignKey
ALTER TABLE IF EXISTS "ClientSpecialPrice" DROP CONSTRAINT IF EXISTS "ClientSpecialPrice_clientId_fkey";

-- DropForeignKey
ALTER TABLE IF EXISTS "ClientSpecialPrice" DROP CONSTRAINT IF EXISTS "ClientSpecialPrice_productId_fkey";

-- DropTable
DROP TABLE IF EXISTS "ClientSpecialPrice";

