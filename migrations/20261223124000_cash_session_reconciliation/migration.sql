-- Admin reconciliation/adjustment on closed cash sessions without altering cashier closing figures.
-- Idempotent and additive: null means not reconciled.
ALTER TABLE "CashSession" ADD COLUMN IF NOT EXISTS "reconciliationAmount" NUMERIC(12,2);
ALTER TABLE "CashSession" ADD COLUMN IF NOT EXISTS "reconciliationNote" TEXT;
ALTER TABLE "CashSession" ADD COLUMN IF NOT EXISTS "reconciledAt" TIMESTAMP(3);
ALTER TABLE "CashSession" ADD COLUMN IF NOT EXISTS "reconciledByUserId" UUID;
DO $$ BEGIN
  ALTER TABLE "CashSession"
    ADD CONSTRAINT "CashSession_reconciledByUserId_fkey"
    FOREIGN KEY ("reconciledByUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
