"""Genera el SQL de carga: sku = EAN cuando hay match confiable, slug si no."""
import csv

D = "/Volumes/Enclosure/DEV/ERP/docs/migracion-odoo/"


def q(v):
    return "NULL" if not v else "'" + v.replace("'", "''") + "'"


prods = list(csv.DictReader(open(D + "productos_con_ean.csv")))
clis = list(csv.DictReader(open(D + "clientes_normalizados.csv")))
cats = sorted({p["category"] for p in prods})


def resolve(p):
    """(sku, barcode). EAN como sku solo si el match es confiable."""
    if p["confianza"] == "generico":
        return "", ""          # linea agrupadora: sin sku (es opcional y unico)
    if p["ean_sepa"] and p["confianza"] == "alta" and p["medida_coincide"] != "no":
        return p["ean_sepa"], p["ean_sepa"]
    return p["sku_actual"], ""


L = ["-- Carga inicial desde Odoo (disdeco) + EAN del dataset SEPA 2026-08-14.",
     "-- sku = EAN cuando el match es confiable; si no, slug del nombre (cargar EAN a mano).",
     "-- Sin precios ni stock.",
     "BEGIN;", "", "-- Categorias"]
for c in cats:
    L.append('INSERT INTO "Category" (name, "updatedAt") SELECT ' + q(c) + ', now()'
             ' WHERE NOT EXISTS (SELECT 1 FROM "Category" WHERE name = ' + q(c) + ');')

n_ean = 0
L += ["", "-- Productos"]
for p in prods:
    sku, bc = resolve(p)
    n_ean += bool(bc)
    if sku:
        L.append(
            'INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") '
            f'SELECT {q(sku)}, {q(p["name"])}, {q(bc)}, c.id, \'unidad\', now() FROM "Category" c '
            f'WHERE c.name = {q(p["category"])} '
            # el desglose puede cambiarle el sku a una fila ya cargada: cortamos
            # tambien por nombre para que un re-run no la duplique
            f'AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = {q(p["name"])});')
    else:
        # sin sku el indice unico no protege (NULL nunca colisiona): corta por nombre
        L.append(
            'INSERT INTO "Product" (sku, name, barcode, "categoryId", "unitLabel", "updatedAt") '
            f'SELECT NULL, {q(p["name"])}, NULL, c.id, \'unidad\', now() FROM "Category" c '
            f'WHERE c.name = {q(p["category"])} '
            f'AND NOT EXISTS (SELECT 1 FROM "Product" WHERE name = {q(p["name"])});')

L += ["", "-- Clientes (priceTier por defecto)"]
for c in clis:
    L.append(
        'INSERT INTO "Client" (name, address, phone, "priceTierId", "updatedAt") '
        f'SELECT {q(c["name"])}, {q(c["address"])}, {q(c["phone"])}, t.id, now() '
        'FROM "PriceTier" t WHERE t."isDefault" = true '
        f'AND NOT EXISTS (SELECT 1 FROM "Client" WHERE name = {q(c["name"])}) LIMIT 1;')

L += ["", "COMMIT;"]
open(D + "carga_odoo.sql", "w").write("\n".join(L) + "\n")

# Variante para base ya cargada con el sku slug: renombra el sku al EAN.
U = ["-- Si ya cargaste con el sku legible: pasa el sku al EAN.", "BEGIN;"]
for p in prods:
    sku, bc = resolve(p)
    if bc:
        U.append(f'UPDATE "Product" SET sku = {q(sku)}, barcode = {q(bc)} '
                 f'WHERE sku = {q(p["sku_actual"])};')
    elif p["confianza"] == "generico":
        U.append(f'UPDATE "Product" SET sku = NULL WHERE sku = {q(p["sku_actual"])};')
U += ["COMMIT;"]
open(D + "migrar_sku_a_ean.sql", "w").write("\n".join(U) + "\n")

# CSV de referencia sku final <-> nombre
with open(D + "productos_sku_final.csv", "w", newline="") as f:
    w = csv.writer(f)
    w.writerow(["sku", "name", "category", "barcode", "sku_es_ean", "confianza"])
    for p in prods:
        sku, bc = resolve(p)
        w.writerow([sku, p["name"], p["category"], bc, "si" if bc else "no", p["confianza"]])
    for r in csv.DictReader(open(D + "desglose_skyy_smirnoff.csv")):
        if r["estado"] == "nuevo":      # sabores desglosados de las lineas genericas
            w.writerow([r["sku"], r["name"], r["category"], r["barcode"], "si", "desglose"])

print(len(prods), "productos —", n_ean, "con sku EAN,", len(prods) - n_ean, "con slug")
print(len(clis), "clientes,", len(cats), "categorias")
