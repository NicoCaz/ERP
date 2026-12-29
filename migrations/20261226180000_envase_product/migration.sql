-- Register product sold by entered amount, like QUESO-SUELTO. No stock and no price list.
INSERT INTO "Product" ("sku", "name", "categoryId", "unitLabel", "isStockManaged", "isActive")
VALUES ('ENVASE', 'Envase', '00000000-0000-0000-0000-000000000001'::uuid, 'unidad', false, true)
ON CONFLICT ("sku") DO NOTHING;
