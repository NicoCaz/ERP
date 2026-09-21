-- Crear tabla PurchaseReceipt para almacenar fotos de comprobantes escaneados
CREATE TABLE IF NOT EXISTS "PurchaseReceipt" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "reference" TEXT,
  "imageBase64" TEXT NOT NULL,
  "createdAt" TIMESTAMP WITH TIME ZONE DEFAULT now() NOT NULL
);

-- Agregar receiptId a StockMovement para vincular el comprobante
ALTER TABLE "StockMovement" ADD COLUMN IF NOT EXISTS "receiptId" UUID REFERENCES "PurchaseReceipt"("id") ON DELETE SET NULL;
