
-- DropForeignKey
ALTER TABLE "ClientSpecialPrice" DROP CONSTRAINT "ClientSpecialPrice_clientId_fkey";

-- DropForeignKey
ALTER TABLE "ClientSpecialPrice" DROP CONSTRAINT "ClientSpecialPrice_productId_fkey";

-- DropTable
DROP TABLE "ClientSpecialPrice";

