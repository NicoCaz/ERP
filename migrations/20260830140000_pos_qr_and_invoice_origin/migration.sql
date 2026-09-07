-- QR (Mercado Pago y similares) es un medio de cobro propio: comparte con tarjeta
-- la obligacion de comprobante, pero se concilia contra otro proveedor, asi que
-- no se puede guardar como CARD sin arruinar el arqueo.
ALTER TYPE "PaymentMethod" ADD VALUE IF NOT EXISTS 'QR';

-- Hoy no hay delegacion de claves ante ARCA: el adapter que corre es el fake y
-- los CAE que emite son ficticios. Sin esta marca, el dia que entren los
-- certificados reales no habria forma de distinguir un CAE simulado de uno
-- valido dentro de la misma tabla. Default true = si alguien inserta sin
-- declarar origen, se asume simulado (falla hacia el lado seguro).
ALTER TABLE "Invoice" ADD COLUMN IF NOT EXISTS "isMock" BOOLEAN NOT NULL DEFAULT true;
