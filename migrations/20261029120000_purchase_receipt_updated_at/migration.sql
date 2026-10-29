-- schema.ts declara PurchaseReceipt con ...timestamps (createdAt + updatedAt), pero
-- 20260921160000_purchase_receipts no creó "updatedAt": todo INSERT de un comprobante
-- escaneado fallaba con column "updatedAt" does not exist.
ALTER TABLE "PurchaseReceipt" ADD COLUMN IF NOT EXISTS "updatedAt" TIMESTAMP NOT NULL DEFAULT now();
