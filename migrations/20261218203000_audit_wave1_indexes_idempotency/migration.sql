-- Audit wave 1: checkout idempotency key and missing indexes.
-- Idempotent on purpose; no CONCURRENTLY because migrate.mjs runs the file as one multi-statement block.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "clientRequestId" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "Order_clientRequestId_key" ON "Order"("clientRequestId") WHERE "clientRequestId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "OrderItem_orderId_idx" ON "OrderItem"("orderId");
CREATE INDEX IF NOT EXISTS "Payment_orderId_idx" ON "Payment"("orderId");
CREATE INDEX IF NOT EXISTS "StockMovement_createdAt_idx" ON "StockMovement"("createdAt" DESC);
CREATE INDEX IF NOT EXISTS "StockMovement_reference_idx" ON "StockMovement"("reference") WHERE "reference" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "Order_deliveryRouteId_idx" ON "Order"("deliveryRouteId") WHERE "deliveryRouteId" IS NOT NULL;
CREATE INDEX IF NOT EXISTS "CashMovement_type_status_createdAt_idx" ON "CashMovement"("type", "status", "createdAt" DESC);
