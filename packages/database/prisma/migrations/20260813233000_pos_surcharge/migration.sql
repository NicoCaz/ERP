-- AlterTable
ALTER TABLE "Payment" ADD COLUMN     "surcharge" DECIMAL(12,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "Settings" ADD COLUMN     "cardSurchargePercent" DECIMAL(5,2) NOT NULL DEFAULT 0;

