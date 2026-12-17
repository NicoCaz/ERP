-- Presupuesto: an order saved as a quote records no payment, debt or invoice until confirmed.
-- Additive and idempotent. ADD VALUE cannot be used in the same transaction that adds it,
-- so run this file on its own (psql -f, no -1).
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'QUOTE';
