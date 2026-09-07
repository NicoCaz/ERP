-- Alcanza el historial de migraciones al schema: CashSession, Invoice, canal de venta
-- y demas cambios que se habian aplicado con `prisma db push` sin quedar registrados.
-- Escrita idempotente: corre igual en una base limpia que en una que ya tenia
-- estos objetos por db push.
-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "SalesChannel" AS ENUM ('LOCAL', 'DISTRIBUIDORA');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "CashSessionStatus" AS ENUM ('OPEN', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "IvaCondition" AS ENUM ('CONSUMIDOR_FINAL', 'MONOTRIBUTO', 'RESPONSABLE_INSCRIPTO', 'EXENTO');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "InvoiceType" AS ENUM ('FACTURA_C');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- CreateEnum
DO $$ BEGIN
    CREATE TYPE "InvoiceStatus" AS ENUM ('PENDING', 'ISSUED', 'ERROR');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AlterTable
ALTER TABLE "Client" ADD COLUMN IF NOT EXISTS "ivaCondition" "IvaCondition" NOT NULL DEFAULT 'CONSUMIDOR_FINAL';

-- AlterTable
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "cashSessionId" UUID,
ADD COLUMN IF NOT EXISTS "channel" "SalesChannel" NOT NULL DEFAULT 'DISTRIBUIDORA';

-- AlterTable
ALTER TABLE "OrderItem" ADD COLUMN IF NOT EXISTS "description" TEXT;

-- AlterTable
ALTER TABLE "Product" ADD COLUMN IF NOT EXISTS "barcode" TEXT,
ADD COLUMN IF NOT EXISTS "imageUrl" TEXT,
ADD COLUMN IF NOT EXISTS "isStockManaged" BOOLEAN NOT NULL DEFAULT true,
ADD COLUMN IF NOT EXISTS "minStock" INTEGER NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "StockMovement" ADD COLUMN IF NOT EXISTS "userId" UUID;

-- CreateTable
CREATE TABLE IF NOT EXISTS "CashSession" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "userId" UUID NOT NULL,
    "channel" "SalesChannel" NOT NULL,
    "status" "CashSessionStatus" NOT NULL DEFAULT 'OPEN',
    "openingCash" DECIMAL(12,2) NOT NULL,
    "closingCash" DECIMAL(12,2),
    "openedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CashSession_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE IF NOT EXISTS "Invoice" (
    "id" UUID NOT NULL DEFAULT gen_random_uuid(),
    "orderId" UUID NOT NULL,
    "type" "InvoiceType" NOT NULL DEFAULT 'FACTURA_C',
    "status" "InvoiceStatus" NOT NULL DEFAULT 'PENDING',
    "puntoDeVenta" INTEGER NOT NULL,
    "numero" INTEGER,
    "cae" TEXT,
    "caeVto" TIMESTAMP(3),
    "cuit" TEXT NOT NULL,
    "importeTotal" DECIMAL(12,2) NOT NULL,
    "arcaRequest" TEXT,
    "arcaResponse" TEXT,
    "arcaErrorMsg" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Invoice_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX IF NOT EXISTS "CashSession_userId_status_idx" ON "CashSession"("userId", "status");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Invoice_orderId_idx" ON "Invoice"("orderId");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Invoice_status_idx" ON "Invoice"("status");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Invoice_puntoDeVenta_numero_type_key" ON "Invoice"("puntoDeVenta", "numero", "type");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Order_channel_idx" ON "Order"("channel");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Order_cashSessionId_idx" ON "Order"("cashSessionId");

-- CreateIndex
CREATE UNIQUE INDEX IF NOT EXISTS "Product_barcode_key" ON "Product"("barcode");

-- CreateIndex
CREATE INDEX IF NOT EXISTS "Product_barcode_idx" ON "Product"("barcode");

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "Order" ADD CONSTRAINT "Order_cashSessionId_fkey" FOREIGN KEY ("cashSessionId") REFERENCES "CashSession"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "CashSession" ADD CONSTRAINT "CashSession_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- AddForeignKey
DO $$ BEGIN
    ALTER TABLE "Invoice" ADD CONSTRAINT "Invoice_orderId_fkey" FOREIGN KEY ("orderId") REFERENCES "Order"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

