-- Desglose de las lineas genericas SKYY / SMIRNOFF en sabores con EAN.
-- Las genericas quedan con sku NULL (requiere la migracion 20260814120000_sku_optional).
BEGIN;

-- 1) las genericas pierden el sku (siguen existiendo como linea de venta)
UPDATE "Product" SET sku = NULL WHERE name = 'SKYY SABORIZADOS';
UPDATE "Product" SET sku = NULL WHERE name = 'SKYY SABORIZADOS 750ML';
UPDATE "Product" SET sku = NULL WHERE name = 'SKYY SURTIDOS';
UPDATE "Product" SET sku = NULL WHERE name = 'SMIRNOFF SABORES 473ML';
UPDATE "Product" SET sku = NULL WHERE name = 'SMIRNOFF SABORES 700ML';
UPDATE "Product" SET sku = NULL WHERE name = 'SMIRNOFF SURTIDOS';

-- 2) filas que ya existen con otro nombre: solo les cargamos el EAN
UPDATE "Product" SET sku = '7791250003127', barcode = '7791250003127' WHERE name = 'SMIRNOFF MANZANA 473ML' AND sku IS DISTINCT FROM '7791250003127';
UPDATE "Product" SET sku = '7791250001857', barcode = '7791250001857' WHERE name = 'SMIRNOFF MANZANA 700ML' AND sku IS DISTINCT FROM '7791250001857';

-- 3) alta de los sabores que no tenias cargados
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791200200873', 'SKYY DAMASCO 700ML', '7791200200873', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SKYY DAMASCO 700ML' OR sku = '7791200200873');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791200200613', 'SKYY MARACUYA 750ML', '7791200200613', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SKYY MARACUYA 750ML' OR sku = '7791200200613');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791200200842', 'SKYY NARANJA SANGRE 700ML', '7791200200842', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SKYY NARANJA SANGRE 700ML' OR sku = '7791200200842');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791200200774', 'SKYY NARANJA SANGRE 750ML', '7791200200774', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SKYY NARANJA SANGRE 750ML' OR sku = '7791200200774');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791200200859', 'SKYY PIÑA 700ML', '7791200200859', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SKYY PIÑA 700ML' OR sku = '7791200200859');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791250003097', 'SMIRNOFF NARANJA Y LIMA 700ML', '7791250003097', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SMIRNOFF NARANJA Y LIMA 700ML' OR sku = '7791250003097');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791250003011', 'SMIRNOFF POMELO Y LIMA 700ML', '7791250003011', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SMIRNOFF POMELO Y LIMA 700ML' OR sku = '7791250003011');
INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") SELECT '7791250003202', 'SMIRNOFF TROPICAL 700ML', '7791250003202', c.id, 'unidad', now() FROM "Category" c WHERE c.name = 'Bebidas blancas y whisky' AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = 'SMIRNOFF TROPICAL 700ML' OR sku = '7791250003202');

COMMIT;
