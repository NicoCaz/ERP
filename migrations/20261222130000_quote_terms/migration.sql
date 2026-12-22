-- What a quote agreed besides its prices, so confirming it does not fall back to cash.
-- Additive and idempotent: null for every order that is not a quote and for older quotes.
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "quotePaymentMethod" "PaymentMethod";
ALTER TABLE "Order" ADD COLUMN IF NOT EXISTS "quoteSurchargePct" NUMERIC(4, 2);
