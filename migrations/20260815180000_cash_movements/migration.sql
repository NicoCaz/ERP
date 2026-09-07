-- Retiros de caja, pagos a proveedores y sueldos diarios atados a la sesion.
-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "CashMovementType" AS ENUM ('WITHDRAWAL', 'SUPPLIER', 'SALARY');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "CashMovementStatus" AS ENUM ('ACTIVE', 'CANCELLED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterEnum
ALTER TYPE "ExpenseCategory" ADD VALUE IF NOT EXISTS 'SUPPLIERS';

-- CreateTable
CREATE TABLE IF NOT EXISTS "CashMovement" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "cashSessionId" UUID NOT NULL,
    "type" "CashMovementType" NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "description" TEXT NOT NULL,
    "payee" TEXT,
    "expenseId" UUID,
    "status" "CashMovementStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashMovement_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "CashMovement_expenseId_key" ON "CashMovement"("expenseId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CashMovement_cashSessionId_status_idx" ON "CashMovement"("cashSessionId", "status");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CashMovement" ADD CONSTRAINT "CashMovement_expenseId_fkey" FOREIGN KEY ("expenseId") REFERENCES "Expense"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
