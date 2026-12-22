-- How a debt collection was paid, so QR collections stay out of the expected cash of the till.
-- Additive and idempotent: null means cash (every collection registered before this column).
ALTER TABLE "AccountTransaction" ADD COLUMN IF NOT EXISTS "paymentMethod" "PaymentMethod";
