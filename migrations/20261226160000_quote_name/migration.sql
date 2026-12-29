-- Walk-in quotes use the existing Consumidor Final account, never a new Client.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "quoteName" TEXT;
